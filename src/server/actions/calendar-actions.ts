"use server";
import { logger } from "@/lib/logger";

/**
 * Calendar Module V2 - Server Actions
 * Handles guild events with 5 Dofus types, roster management, and Discord sync.
 */

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { auth } from "@/auth";
import { getUserContext } from "@/server/actions/user-actions";
import { deleteChannelMessage } from "@/server/discord";
import { buildClassSelectRow } from "@/server/discord-class-dispatch";
import { rateLimit } from "@/lib/ratelimit";
import { decrypt } from "@/lib/encryption";
import { getMetamobServerName, resolveMetamobServer } from "@/lib/metamob-servers";
import { kralamoureParticipantsCount } from "@/lib/kralamoure-event";
import { syncGuildKralamoureEvents } from "@/server/kralamoure-events";
import { isAgendaMirror, agendaMirrorSource } from "@/lib/agenda-mirror";
import { shouldBlindAutoClose } from "@/lib/calendar-auto-close";
import { canCreateCalendarEventType, canEditCalendarEvent } from "@/lib/calendar-permissions";
import { isCalendarChannelMissingError } from "@/lib/calendar-publish-error";
import { getInternalGuildId } from "@/server/guild-id";
import { deriveDashboardCalendar } from "@/lib/dashboard-calendar";
import { enrichEventsWithIllustrations } from "@/server/event-dungeon-image";
import {
    deleteEventDiscordMessage,
    deleteReminderMessageRefs,
    type ReminderMessageRef,
} from "@/server/calendar-message-cleanup";
import { startOfWeek, addDays } from "date-fns";
import { getAppBaseUrl } from "@/lib/utils";
import { getDisplayName } from "@/lib/display-name";
import { getUserAllowedClasses, resolveOwnedClass } from "@/lib/user-character-classes";
import { loadClassProfileByUserId } from "@/server/character-class-profile";
import { Prisma } from "@prisma/client";
import { buildStandBy, canToggleStandBy, isStandByActive } from "@/lib/group-standby";
import {
    assertRaidClosureRoute,
    buildRaidUndoMetadata,
    shouldRepublishAfterUndo,
    validateRaidClosureInput,
    resolveUndoRefundPurpleKamas,
} from "@/lib/raid-closure-rules";
import {
    buildRaidPresenceRows,
    isUserOnVacationAt,
    raidPresenceRetentionCutoff,
    summarizeRaidPresence,
    validateRaidAbsences,
    RAID_PRESENCE_RETENTION_DAYS,
    RAID_PRESENCE_STATUSES,
    type RaidAbsenceReason,
    type RaidPresenceStatus,
    type RaidPresenceSummary,
} from "@/lib/raid-presence";
import { DatePollInputSchema } from "@/lib/polls/post-date-poll-input";
import { normalizeDatePollOptions } from "@/lib/polls/post-date-poll";
import {
    closePostDatePollsForSource,
    createPostDatePollRecord,
    removePostDatePollVotesForUser,
} from "@/server/polls/post-date-poll-service";

// ============================================
// LOCAL ENUM DEFINITIONS (mirrors Prisma schema)
// ============================================

const GUILD_EVENT_TYPES = [
    "RAID_OFFICIAL",
    "EVENT_GUILD",
    "SESSION_MISSIONS",
    "SORTIE_FARM",
    "ALMANAX_BONUS",
    "GUILD_MISSION",
    "SONGES_RUN",
    "DUNGEON_FARM",
    "SOCIAL",
    "OFFICIAL_RESET",
    "OTHERS"
] as const;

const EVENT_STATUSES = ["DRAFT", "PUBLISHED", "COMPLETED", "CANCELLED"] as const;
const RECURRENCE_TYPES = ["UNIQUE", "WEEKLY", "MONTHLY"] as const;

// ============================================
// SCHEMAS
// ============================================

const GuildEventSchema = z.object({
    title: z.string().min(3, "Le titre doit faire au moins 3 caractères").max(100),
    description: z.string().max(2000).optional(),
    type: z.enum(GUILD_EVENT_TYPES),
    status: z.enum(EVENT_STATUSES).optional().default("PUBLISHED"),
    startDate: z.date(),
    endDate: z.date(),
    recurrence: z.enum(RECURRENCE_TYPES).optional().default("UNIQUE"),
    location: z.string().max(100).optional(),
    maxParticipants: z.number().int().min(1).nullable().optional(),
    notifyBefore: z.number().int().min(0).nullable().optional(),
    metadata: z.any().optional(), // Dynamic per type
    missionIds: z.array(z.string()).optional(), // For SESSION_MISSIONS
    publishOnDiscord: z.boolean().optional().default(false),
    mentionRoleIds: z.array(z.string()).optional().default([]),
    /**
     * Classe du créateur — utilisée là où il est **inscrit d'office** (raids : slot 1).
     * Validée côté serveur contre son roster (main + mules), fail-closed.
     */
    creatorClass: z.string().max(30).nullable().optional(),
    /** Membres à inscrire d'office dès la création (profils actifs de la guilde). */
    memberProfileIds: z.array(z.string().min(1).max(64)).max(20).default([]),
    /** Classe choisie par membre pré-inscrit (profileId → classe), validée contre son roster. */
    memberClasses: z
        .record(z.string().max(64), z.string().trim().max(30))
        .refine((map) => Object.keys(map).length <= 20, { message: "Trop de classes de membres" })
        .optional(),
    /** Sondage de dates optionnel créé avec le post (ignoré en édition). */
    datePoll: DatePollInputSchema.optional().nullable(),
}).refine(data => data.endDate > data.startDate, {
    message: "La date de fin doit être après la date de début",
    path: ["endDate"]
}).refine(data => {
    if (data.type === "RAID_OFFICIAL" && data.maxParticipants && data.maxParticipants > 16) {
        return false;
    }
    return true;
}, {
    message: "Les raids sont limités à 16 joueurs maximum",
    path: ["maxParticipants"]
});

const RegisterEventSchema = z.object({
    classe: z.string().max(50).optional(),
    comment: z.string().max(200).optional(),
});

/**
 * Miroirs agenda R1 (DJ/Songes) : lecture seule pour tout le monde, même admin
 * (décision D6) — toute inscription ou modification se fait dans le post
 * d'origine. `true` = mutation refusée.
 */
const MIRROR_READONLY_ERROR = "Miroir lecture seule — rendez-vous sur le post d'origine";
async function isReadonlyMirror(guildId: string, eventId: string): Promise<boolean> {
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true },
    });
    if (!guildConfig) return false;
    const event = await db.guildEvent.findUnique({
        where: { id: eventId },
        select: { guildId: true, metadata: true },
    });
    return !!event && event.guildId === guildConfig.id && isAgendaMirror(event.metadata);
}

type GuildKralamoureConfig = {
    id: string;
    dofusServerId?: string | null;
    dofusServerName?: string | null;
};

/**
 * Résout le serveur Metamob de la guilde + une clé déchiffrée (utilisateur ou
 * membre en repli), puis synchronise/importe les ouvertures Kralamoure.
 * Fail-soft : renvoie une liste vide sans casser la lecture du calendrier.
 */
async function syncGuildKralamoureForCalendar(
    guildConfig: GuildKralamoureConfig,
    preferredUserId: string | null | undefined,
    options: { now?: Date } = {},
): Promise<{ server: { id: number; name: string } | null; events: any[] }> {
    const now = options.now ?? new Date();
    const userProfile = preferredUserId
        ? await db.userProfile.findFirst({
              where: { userId: preferredUserId, guildId: guildConfig.id },
              select: { metamobServerId: true, metamobApiKey: true },
          })
        : null;

    const configured = resolveMetamobServer({
        dofusServerId: guildConfig.dofusServerId,
        dofusServerName: guildConfig.dofusServerName,
    });
    const fallbackId = userProfile?.metamobServerId ?? null;
    const server = configured ?? (
        fallbackId
            ? { id: fallbackId, name: getMetamobServerName(fallbackId) ?? "Serveur" }
            : null
    );
    if (!server) return { server: null, events: [] };

    // 🔑 La clé API est **chiffrée en base** : envoyée brute, elle fait répondre
    // « Erreur 400 de l'API » (mesure Sentry du 09/11/2026, `JAVASCRIPT-NEXTJS-2N`).
    let apiKey = userProfile?.metamobApiKey
        ? (decrypt(userProfile.metamobApiKey) || undefined)
        : undefined;
    if (!apiKey) {
        const memberWithKey = await db.userProfile.findFirst({
            where: { guildId: guildConfig.id, metamobApiKey: { not: null }, status: "ACTIVE" },
            select: { metamobApiKey: true },
            orderBy: { metamobLastSync: "desc" },
        });
        apiKey = memberWithKey?.metamobApiKey
            ? (decrypt(memberWithKey.metamobApiKey) || undefined)
            : undefined;
    }
    if (!apiKey) return { server, events: [] };

    try {
        const sync = await syncGuildKralamoureEvents({
            guildId: guildConfig.id,
            serverId: server.id,
            serverName: server.name,
            guildApiKey: apiKey,
            // Toujours « aujourd'hui » : la synchro ne dépend jamais de la fenêtre
            // affichée dans le calendrier (sinon naviguer au mois prochain annulerait
            // les événements intermédiaires).
            from: now.toISOString().slice(0, 10),
            now,
        });
        return { server, events: sync.events };
    } catch (error) {
        logger.warn("[Calendar] Failed to sync Krala counts in list", error);
        return { server, events: [] };
    }
}

// ============================================
// TYPES
// ============================================

export type GuildEventInput = z.infer<typeof GuildEventSchema>;

/**
 * Retire les marqueurs de clôture **d'office** : le capitaine reprend la main
 * (`metadata.completedAt` devient le seul discriminant d'une clôture humaine).
 */
function stripSystemClosure(meta: Record<string, unknown>): Record<string, unknown> {
    const next = { ...meta };
    delete next.closedBySystem;
    delete next.systemClosedAt;
    return next;
}

// ============================================
// READ ACTIONS
// ============================================

/**
 * Fetch events for a guild within a date range
 */
export async function getCalendarEvents(guildId: string, start: Date, end: Date) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié", events: [] };
    if (!ctx.isMember) return { success: false, error: "Accès restreint aux membres", events: [] };

    // SECURITY: Limit date range to prevent DB overload (max 60 days)
    const MAX_RANGE_MS = 60 * 24 * 60 * 60 * 1000;
    if (end.getTime() - start.getTime() > MAX_RANGE_MS) {
        return { success: false, error: "Plage de dates trop large (max 60 jours)", events: [] };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, dofusServerId: true, dofusServerName: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée", events: [] };

        const now = new Date();

        // Import automatique des ouvertures Kralamoure du serveur de la guilde
        // (avant la lecture : les nouveaux événements doivent apparaître tout de suite).
        const kralaSync = await syncGuildKralamoureForCalendar(guildConfig, ctx.id, { now });
        const liveKralaEvents = kralaSync.events;

        // ⚠️ LECTURE SEULE : la clôture d'office vit désormais dans la passe de fond
        // (`@/server/calendar-auto-close-core`, cron `calendar-auto-close`), seule à
        // purger les messages Discord. Une lecture ne doit jamais changer un statut
        // (c'est ce qui clôturait des raids sans points, sans rien nettoyer).
        // Ici on ne fait que **dériver** l'affichage avec la règle unique.

        const events = await db.guildEvent.findMany({
            where: {
                guildId: guildConfig.id,
                startDate: { gte: start },
                endDate: { lte: end },
                // Only show published/completed events to non-admins
                ...(ctx.canManageCalendar ? {} : { status: { in: ["PUBLISHED", "COMPLETED"] } })
            },
            include: {
                creator: {
                    select: { name: true, image: true }
                },
                participants: {
                    include: {
                        user: {
                            select: {
                                id: true,
                                name: true,
                                image: true,
                                profiles: {
                                    where: { guildId: guildConfig.id },
                                    select: { discordNickname: true, classe: true }
                                }
                            }
                        }
                    },
                    orderBy: { position: "asc" },
                    take: 10
                },
                _count: {
                    select: { participants: true }
                }
            },
            orderBy: { startDate: "asc" },
            take: 500 // Limit max events per request
        });

        // Patch: Override type and SYNC COUNTS for Kralamoure events
        const patchedEvents = events.map(event => {
            // Même règle que la passe de fond : un raid qui attend sa clôture reste affiché
            // « Publié » (le rappel de clôture part à +24 h, la clôture d'office n'a lieu
            // qu'à +48 h) — sinon l'agenda annoncerait « terminé » un raid non clôturé.
            // Un miroir DJ/Songes n'est jamais « terminé » par sa seule date.
            const isPast = shouldBlindAutoClose({
                type: event.type,
                endDate: event.endDate,
                now,
                isMirror: isAgendaMirror(event.metadata),
            });
            const effectiveStatus = (isPast && event.status === "PUBLISHED") ? "COMPLETED" : event.status;
            const meta = event.metadata as any;
            if (meta?.isKralamoure) {
                let liveCount = kralamoureParticipantsCount(meta);
                if (meta.metamobId && liveKralaEvents.length > 0) {
                    const match = liveKralaEvents.find(k => k.id === meta.metamobId);
                    if (match) liveCount = match.participants_count || 0;
                }
                
                return { 
                    ...event, 
                    status: effectiveStatus as any,
                    type: "KRALAMOURE" as any,
                    _count: { participants: liveCount } // Override count for display
                };
            }
            return {
                ...event,
                status: effectiveStatus as any,
            };
        });

        const enrichedEvents = await enrichEventsWithIllustrations(patchedEvents);
        return { success: true, events: enrichedEvents };
    } catch (error) {
        logger.error("[Calendar] getEvents Error:", error);
        return { success: false, error: "Erreur serveur", events: [] };
    }
}

/**
 * Get event details with participants
 */
export async function getCalendarEventDetails(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };


    // KRALAMOURE HANDLING
    if (eventId.startsWith("krala-")) {
        const kralaId = parseInt(eventId.split("-")[1]);
        if (isNaN(kralaId)) return { success: false, error: "ID invalide" };

        const { getExternalKralamoureDetails } = await import("@/server/actions/event-actions");
        const details = await getExternalKralamoureDetails(kralaId, guildId, 0); // Force fresh fetch for modal

        if (!details) return { success: false, error: "Événement Metamob introuvable" };

        // Check if current user has a Metamob API key (fallback to any of their profiles)
        const userProfile = await db.userProfile.findFirst({
            where: { 
                userId: ctx.id!, 
                metamobApiKey: { not: null } 
            },
            select: { metamobApiKey: true }
        });

        // Map to EventDetail structure
        const event = {
            id: eventId,
            title: `Ouverture Kralamoure (${details.server.name})`,
            description: details.description || "Pas de description",
            type: "KRALAMOURE", // Special type we will handle in frontend
            status: "PUBLISHED",
            startDate: new Date(details.event_datetime),
            endDate: new Date(new Date(details.event_datetime).getTime() + 60 * 60 * 1000), // Subtly incorrect but fine for display
            location: "Antre du Kralamoure Géant (-60, -8)",
            maxParticipants: 48,
            creator: {
                id: "metamob",
                name: details.creator,
                image: null
            },
            participants: (details.participants || []).map((p, i) => ({
                id: `krala-part-${i}`,
                status: "REGISTERED",
                position: i + 1,
                user: {
                    id: `external-${i}`,
                    name: `${p.username} (${p.character_count})`,
                    image: null,
                    profiles: []
                }
            })),
            _count: { participants: details.participants_count }
        };

        return { success: true, event, hasMetamobKey: !!userProfile?.metamobApiKey };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            include: {
                creator: { select: { id: true, name: true, image: true } },
                participants: {
                    include: {
                        user: {
                            select: {
                                id: true,
                                name: true,
                                image: true,
                                profiles: {
                                    where: { guildId: guildConfig.id },
                                    select: { discordNickname: true, classe: true }
                                }
                            }
                        }
                    },
                    orderBy: { position: "asc" }
                }
            }
        });

        if (!event) return { success: false, error: "Événement introuvable" };

        // Statut **dérivé** pour l'affichage — aucune écriture (la clôture d'office vit
        // dans la passe de fond, avec la purge Discord). Même règle unique : un raid n'est
        // « terminé » qu'à +48 h, pour que le rappel de clôture ait le temps de partir.
        const now = new Date();
        const isPast = shouldBlindAutoClose({
            type: event.type,
            endDate: event.endDate,
            now,
            isMirror: isAgendaMirror(event.metadata),
        });
        const effectiveStatus = (isPast && event.status === "PUBLISHED") ? "COMPLETED" : event.status;

        // Clone event to allow modification
        const eventData = { ...event, status: effectiveStatus as any };

        // KRALAMOURE HANDLING (Imported Events)
        const meta = eventData.metadata as any;
        if (meta?.isKralamoure && meta?.metamobId) {
            // Override type
            (eventData as any).type = "KRALAMOURE";

            // Try to fetch live participants from Metamob
            try {
                const { getExternalKralamoureDetails } = await import("@/server/actions/event-actions");
                const details = await getExternalKralamoureDetails(meta.metamobId, guildId, 0); // Force fresh fetch for modal

                if (details && details.participants) {
                    // Replace participants with live data
                    (eventData as any).participants = details.participants.map((p: any, i: number) => ({
                        id: `krala-part-${i}`,
                        status: "REGISTERED",
                        position: i + 1,
                        user: {
                            id: `external-${i}`,
                            name: `${p.username} (${p.character_count})`,
                            image: null,
                            profiles: []
                        }
                    }));
                    (eventData as any)._count = { participants: details.participants_count };

                    // Fraîcheur : relire la metadata juste avant l'écriture pour ne pas
                    // écraser un compteur mis à jour par la synchro pendant l'appel réseau.
                    const freshRow = await db.guildEvent.findUnique({
                        where: { id: eventId, guildId: guildConfig.id },
                        select: { metadata: true },
                    });
                    const latestMeta = (freshRow?.metadata as any) ?? meta;
                    db.guildEvent.update({
                        where: { id: eventId, guildId: guildConfig.id },
                        data: {
                            metadata: {
                                ...latestMeta,
                                metamobParticipants: details.participants,
                                metamobParticipantsCount: details.participants_count ?? details.participants.length,
                                metamobCharacterCount: details.character_count ?? latestMeta.metamobCharacterCount ?? 0,
                            },
                        }
                    }).catch(() => { }); // Fire-and-forget
                }
            } catch (err) {
                logger.error("Failed to refresh Kralamoure participants", err);
            }

            // Fallback: if live fetch failed or returned null, use cached metadata participants
            if ((eventData as any).participants.length === 0 && meta.metamobParticipants?.length > 0) {
                (eventData as any).participants = meta.metamobParticipants.map((p: any, i: number) => ({
                    id: `krala-cache-${i}`,
                    status: "REGISTERED",
                    position: i + 1,
                    user: {
                        id: `cached-${i}`,
                        name: typeof p === "string" ? p : `${p.username}${p.character_count ? ` (${p.character_count})` : ""}`,
                        image: null,
                        profiles: []
                    }
                }));
            }
        }

        const isKrala = meta?.isKralamoure && meta?.metamobId;
        let hasMetamobKey = false;
        if (isKrala) {
            const userProfile = await db.userProfile.findFirst({
                where: { 
                    userId: ctx.id!, 
                    metamobApiKey: { not: null }
                },
                select: { metamobApiKey: true }
            });
            hasMetamobKey = !!userProfile?.metamobApiKey;
        }

        // Annotate raid participants who already played this week
        if (eventData.type === "RAID_OFFICIAL" && eventData.participants.length > 0) {
            const weekStart = new Date();
            weekStart.setDate(weekStart.getDate() - weekStart.getDay() + 1);
            weekStart.setHours(0, 0, 0, 0);

            const participantsWithCompletedRaids = await db.eventParticipant.findMany({
                where: {
                    userId: { in: eventData.participants.map((p: any) => p.userId) },
                    status: "REGISTERED",
                    event: {
                        guildId: guildConfig.id,
                        type: "RAID_OFFICIAL",
                        status: "COMPLETED",
                        startDate: { gte: weekStart }
                    }
                },
                select: { userId: true }
            });
            const repeatUserIds = new Set(participantsWithCompletedRaids.map((p: any) => p.userId));
            (eventData as any).participants = eventData.participants.map((p: any) => ({
                ...p,
                hasParticipatedThisWeek: repeatUserIds.has(p.userId)
            }));
        }

        const mirrorSource = agendaMirrorSource(eventData.metadata);
        let mirrorDjPost = null;
        let mirrorDreamRun = null;

        if (mirrorSource?.kind === "DJ") {
            const { getDjPostById } = await import("@/server/actions/dungeon-finder-actions");
            const djRes = await getDjPostById(guildId, mirrorSource.id);
            if (djRes.success && djRes.data) {
                mirrorDjPost = djRes.data;
            }
        } else if (mirrorSource?.kind === "SONGES") {
            const { getDreamRunById } = await import("@/server/actions/songes/dream-run-actions");
            const songesRes = await getDreamRunById(guildId, mirrorSource.id);
            if (songesRes.success && songesRes.run) {
                mirrorDreamRun = songesRes.run;
            }
        }

        return {
            success: true,
            event: {
                ...eventData,
                mirrorDjPost,
                mirrorDreamRun,
            },
            hasMetamobKey,
            currentProfileId: ctx.profileId,
            isAdmin: ctx.isAdmin,
        };
    } catch (error) {
        logger.error("[Calendar] getEventDetails Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Get upcoming events for widget
 */
export async function getUpcomingEvents(guildId: string, _days: number = 7) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié", events: [] };
    if (!ctx.isMember) return { success: false, error: "Membre requis", events: [] };

    try {
        const internalGuildId = await getInternalGuildId(guildId);
        if (!internalGuildId) return { success: false, error: "Guilde non trouvée", events: [] };

        const now = new Date();
        // Widget « Agenda de Guilde » : on retourne TOUS les événements de la semaine
        // en cours (LUN→DIM), PUBLISHED + COMPLETED (les événements passés sont
        // auto-complétés en COMPLETED). Fini le filtre `startDate >= now` qui excluait
        // les raids EN COURS (ex: Krala démarré la veille) → « Aucun événement cette
        // semaine » à tort. Le widget filtre ensuite en cours/à venir pour la liste.
        const weekStart = startOfWeek(now, { weekStartsOn: 1 });
        const weekEnd = addDays(weekStart, 7);

        const events = await db.guildEvent.findMany({
            where: {
                guildId: internalGuildId,
                startDate: { gte: weekStart, lt: weekEnd },
                endDate: { gte: now },
                status: "PUBLISHED"
            },
            include: {
                _count: { select: { participants: true } }
            },
            orderBy: { startDate: "asc" },
            take: 20
        });

        return { success: true, events };
    } catch (error) {
        logger.error("[Calendar] getUpcomingEvents Error:", error);
        return { success: false, error: "Erreur serveur", events: [] };
    }
}

/**
 * Returns the currently active RAID_OFFICIAL event (if any).
 * A raid is "active" when its startDate <= now <= endDate and status is PUBLISHED.
 */
export async function getActiveRaid(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return null;

    try {
        const internalGuildId = await getInternalGuildId(guildId);
        if (!internalGuildId) return null;

        const now = new Date();

        const raid = await db.guildEvent.findFirst({
            where: {
                guildId: internalGuildId,
                type: "RAID_OFFICIAL",
                status: "PUBLISHED",
                startDate: { lte: now },
                endDate: { gte: now }
            },
            include: {
                _count: { select: { participants: true } }
            },
            orderBy: { startDate: "desc" }
        });

        return raid;
    } catch {
        return null;
    }
}

/**
 * Calendrier de la page d'accueil — **une seule lecture** `GuildEvent` pour les trois
 * besoins historiques : événements de la semaine (widget), raid actif (bannière) et
 * événement focal (carte Focus). La dérivation est pure (`deriveDashboardCalendar`).
 *
 * La requête ramène les événements publiés non terminés qui :
 * - commencent dans la semaine en cours ;
 * - commencent dans les prochaines 24 h (focus) ;
 * - ou sont des raids officiels démarrés avant la semaine (raid toujours actif).
 */
export async function getDashboardCalendar(guildId: string) {
    const empty = { success: false as const, events: [], activeRaid: null, focusEvent: null };

    const ctx = await getUserContext(guildId);
    // Fail-closed : aucun titre d'événement ni raid ne doit sortir sans l'accès
    // calendrier (le dashboard ne garde que l'Agenda côté UI, mais l'action est
    // appelable directement et alimente aussi le contexte, « Aujourd'hui » et le focus).
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.canViewCalendar) return empty;

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, dofusServerId: true, dofusServerName: true },
        });
        if (!guildConfig) return empty;
        const internalGuildId = guildConfig.id;

        const now = new Date();

        // Le widget Agenda (et le focus) doivent voir les ouvertures Kralamoure
        // importées automatiquement, avec leur compteur Metamob à jour.
        await syncGuildKralamoureForCalendar(guildConfig, ctx.id, { now });

        const weekStart = startOfWeek(now, { weekStartsOn: 1 });
        const weekEnd = addDays(weekStart, 7);
        const focusHorizon = addDays(now, 1);

        const events = await db.guildEvent.findMany({
            where: {
                guildId: internalGuildId,
                status: "PUBLISHED",
                endDate: { gte: now },
                OR: [
                    { startDate: { gte: weekStart, lt: weekEnd } },
                    { startDate: { lte: focusHorizon } },
                    { type: "RAID_OFFICIAL", startDate: { lt: weekStart } },
                ],
            },
            include: { _count: { select: { participants: true } } },
            orderBy: { startDate: "asc" },
            take: 50,
        });

        const eventsWithKralaCounts = events.map((event) => {
            const meta = event.metadata as { isKralamoure?: boolean } | null;
            if (!meta?.isKralamoure) return event;
            return {
                ...event,
                _count: {
                    participants: kralamoureParticipantsCount(event.metadata),
                },
            };
        });

        const enrichedEvents = await enrichEventsWithIllustrations(eventsWithKralaCounts);
        const { weekEvents, activeRaid, focusEvent } = deriveDashboardCalendar(enrichedEvents, now);
        return { success: true as const, events: weekEvents, activeRaid, focusEvent };
    } catch (error) {
        logger.error("[Calendar] getDashboardCalendar Error:", error);
        return empty;
    }
}

// ============================================
// WRITE ACTIONS
// ============================================

/**
 * Basic HTML sanitization to prevent XSS
 */
function sanitizeInput(str: string | null | undefined): string {
    if (!str) return "";
    return str
        .replace(/<[^>]*>/g, "") // Strip tags
        .replace(/javascript:/gi, "") // Strip JS protocol
        .trim();
}

/**
 * Helper to check if a date is on a day strictly before today
 */
function isPastDay(date: Date): boolean {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const checkDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return checkDate < startOfToday;
}

/**
 * Create a new guild event
 */
export async function createCalendarEvent(guildId: string, data: GuildEventInput) {
    const session = await auth();
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !session?.user?.id) return { success: false, error: "Non authentifié" };

    // #55 — rate-limit création d'événements (spam embed Discord).
    const rateLimitResult = await rateLimit(`calendar:create:${session.user.id}:${guildId}`, 10, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop d'événements créés, réessaie dans une minute." };
    }

    const validated = GuildEventSchema.safeParse(data);
    if (!validated.success) return { success: false, error: validated.error.issues[0].message };

    // RBAC : un raid officiel exige RAID_OFFICER (même pour un gestionnaire du calendrier) ;
    // les autres événements exigent la gestion du calendrier.
    if (!canCreateCalendarEventType(validated.data.type, {
        isAdmin: ctx.isAdmin,
        canManageCalendar: ctx.canManageCalendar,
        canManageRaid: ctx.canManageRaid,
    })) {
        return {
            success: false,
            error: validated.data.type === "RAID_OFFICIAL"
                ? "Permission requise: Gestion des Raids"
                : "Permission requise: Gérer le calendrier",
        };
    }

    // Sondage de dates : validé AVANT creation pour ne jamais laisser un post à moitié créé.
    if (validated.data.datePoll) {
        if ((validated.data.recurrence ?? "UNIQUE") !== "UNIQUE") {
            return { success: false, error: "Le sondage de dates n'est pas disponible pour un événement récurrent." };
        }
        const optionsCheck = normalizeDatePollOptions(validated.data.datePoll.options, new Date());
        if (!optionsCheck.ok) return { success: false, error: optionsCheck.error };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const { publishOnDiscord, missionIds, mentionRoleIds, creatorClass, memberProfileIds, memberClasses, datePoll, ...eventData } = validated.data;

        // Membres pré-inscrits : profils actifs de la guilde uniquement, ordre de sélection
        // conservé, créateur ignoré (il est inscrit d'office juste après la création).
        const requestedMemberIds = [...new Set(memberProfileIds)];
        let presetMembers: Array<{
            id: string;
            userId: string;
            displayName: string;
            notificationPrefs: unknown;
            classe: string | null;
        }> = [];
        if (requestedMemberIds.length > 0) {
            const rows = await db.userProfile.findMany({
                where: { id: { in: requestedMemberIds }, guildId: guildConfig.id, status: "ACTIVE" },
                select: {
                    id: true,
                    userId: true,
                    discordNickname: true,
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
                if (row.userId === ctx.id) continue;
                resolvedMembers.push({
                    id: row.id,
                    userId: row.userId,
                    displayName: getDisplayName({
                        discordNickname: row.discordNickname,
                        pseudoDofus: row.pseudoDofus,
                    }),
                    notificationPrefs: row.notificationPrefs,
                    classe: owned.classe,
                });
            }
            presetMembers = resolvedMembers;
        }

        // Classe du créateur : validée contre SON roster (main + mules), fail-closed —
        // une classe qu'il ne possède pas n'est jamais écrite sur son inscription.
        const ownedCreatorClass = resolveOwnedClass(
            creatorClass,
            await loadClassProfileByUserId(ctx.id!, guildId)
        );
        if (!ownedCreatorClass.success) return { success: false, error: ownedCreatorClass.error };

        if (isPastDay(eventData.startDate)) {
            return { success: false, error: "Impossible de créer un événement sur un jour passé." };
        }

        // Merge missionIds into metadata if present
        const finalMetadata = {
            ...(eventData.metadata || {}),
            missionIds: missionIds || [],
            mentionRoleIds: mentionRoleIds || []
        };

        // If Raid, auto-set captain if missing
        if (eventData.type === "RAID_OFFICIAL" && !finalMetadata.raidCaptain) {
            finalMetadata.raidCaptain = ctx.pseudoDofus || ctx.name || "Inconnu";
        }

        // ANTI-DUPLICATE: Check if an event of the SAME TYPE already exists within a +/- 15 min window
        const fifteenMins = 15 * 60 * 1000;
        const potentialDuplicate = await db.guildEvent.findFirst({
            where: {
                guildId: guildConfig.id,
                type: eventData.type,
                startDate: {
                    gte: new Date(eventData.startDate.getTime() - fifteenMins),
                    lte: new Date(eventData.startDate.getTime() + fifteenMins)
                },
                status: { not: "CANCELLED" },
                // EXCEPTION: Don't let imported Kralamoure events block manual creations
                NOT: {
                    metadata: {
                        path: ["isKralamoure"],
                        equals: true
                    }
                }
            },
            select: { title: true }
        });

        if (potentialDuplicate) {
            return {
                success: false,
                error: `Un événement de type "${eventData.type}" existe déjà à un horaire similaire (${potentialDuplicate.title}).`
            };
        }

        const event = await db.guildEvent.create({
            data: {
                ...eventData,
                title: sanitizeInput(eventData.title),
                description: sanitizeInput(eventData.description || ""),
                location: sanitizeInput(eventData.location || ""),
                metadata: finalMetadata,
                guildId: guildConfig.id,
                creatorId: ctx.id!
            }
        });

        if (datePoll) {
            const creatorProfile = await db.userProfile.findFirst({
                where: { userId: ctx.id!, guildId: guildConfig.id },
                select: { id: true },
            });
            if (!creatorProfile) {
                await db.guildEvent.delete({ where: { id: event.id } }).catch(() => null);
                return { success: false, error: "Profil introuvable pour créer le sondage de dates." };
            }
            const createdPoll = await createPostDatePollRecord({
                guildId: guildConfig.id,
                creatorProfileId: creatorProfile.id,
                sourceType: "CALENDAR_EVENT",
                sourceId: event.id,
                options: datePoll.options,
                allowMultipleVotes: datePoll.allowMultipleVotes,
                mentionParticipants: datePoll.mentionParticipants,
                durationHours: datePoll.durationHours,
            });
            if (!createdPoll.ok) {
                await db.guildEvent.delete({ where: { id: event.id } }).catch(() => null);
                return { success: false, error: createdPoll.error };
            }
            const { createAuditLog } = await import("@/server/actions/audit-actions");
            await createAuditLog({
                guildId,
                actorUserId: ctx.id!,
                actorName: ctx.name || "Membre",
                action: "POST_DATE_POLL_CREATED",
                targetType: "POLL",
                targetId: createdPoll.pollId,
                metadata: { sourceType: "CALENDAR_EVENT", eventId: event.id, optionsCount: datePoll.options.length },
            }).catch(() => null);
        }

        // Interrupteur « Agenda » (chantier N, lot N-4) : l'événement entre dans le **flux** de vie
        // de la guilde — un événement qui existe est exactement ce que la préférence annonce
        // (« Un événement existe ou approche »). Une seule ligne, jamais une par membre.
        {
            const { emitGuildActivity } = await import("@/server/guild-activity-emit");
            await emitGuildActivity({
                guildId: guildConfig.id,
                profileId: ctx.id,
                kind: "events",
                entityId: event.id,
                detail: event.title,
            });
        }

        if (event.type === "RAID_OFFICIAL") {
            // Kamas gate applies to the creator too — consistent with processRegistration
            // Only enforced when the admin toggle is ON (raidRequireKamaDonation = true, default)
            const guildConfigFull = await db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { raidRequireKamaDonation: true, raidKamaDonationThreshold: true }
            });
            if (guildConfigFull?.raidRequireKamaDonation) {
                const threshold = (guildConfigFull.raidKamaDonationThreshold ?? 3) * 10_000;
                const { getDofusWeek } = await import("@/lib/date-utils");
                const eventWeek = getDofusWeek(event.startDate);
                const creatorProfile = await db.userProfile.findFirst({
                    where: { userId: ctx.id!, guildId: guildConfig.id },
                    select: { id: true },
                });
                if (creatorProfile) {
                    const weekDonations = await (db as any).kamaDonation.aggregate({
                        _sum: { amount: true },
                        where: {
                            profileId: creatorProfile.id,
                            status: "VALIDATED",
                            weekNumber: eventWeek.week,
                            yearNumber: eventWeek.year,
                        },
                    });
                    const totalDonated = weekDonations._sum.amount ?? 0;
                    if (totalDonated < threshold) {
                        // Roll back the event creation — creator can't participate
                        await db.guildEvent.delete({ where: { id: event.id } });
                        return {
                            success: false,
                            error: `🪙 Don de ${threshold.toLocaleString("fr-FR")} kamas requis pour créer et participer aux raids cette semaine. Tu as donné ${totalDonated.toLocaleString("fr-FR")} kamas validés. Effectue ton don sur le site.`,
                        };
                    }
                }
            }

        }

        // Option B (décision du 23/10/2026) : le créateur est inscrit d'office sur **tous**
        // les événements (plus seulement les raids), slot 1, avec la classe qu'il a choisie.
        // C'est ce qui permet au sélecteur de classe d'exister hors raid.
        await db.eventParticipant.create({
            data: {
                eventId: event.id,
                userId: ctx.id!,
                status: "REGISTERED",
                position: 1,
                // Absente ⇒ repli sur `UserProfile.classe` à l'affichage, comme avant.
                ...(ownedCreatorClass.classe ? { classe: ownedCreatorClass.classe } : {}),
            }
        });

        // Membres pré-inscrits (création) : mêmes règles de capacité que l'inscription
        // directe (REGISTERED tant qu'il reste une place, puis RESERVE / file d'attente).
        if (presetMembers.length > 0) {
            const max = eventData.maxParticipants ?? null;
            let registered = 1; // le créateur occupe la position 1
            let position = 1;
            const createdPreset: Array<{ userId: string; isReserve: boolean }> = [];
            for (const member of presetMembers) {
                position += 1;
                const isReserve = max !== null && registered >= max;
                if (!isReserve) registered += 1;
                await db.eventParticipant.create({
                    data: {
                        eventId: event.id,
                        userId: member.userId,
                        status: isReserve ? "RESERVE" : "REGISTERED",
                        position,
                        ...(member.classe ? { classe: member.classe } : {}),
                    },
                });
                createdPreset.push({ userId: member.userId, isReserve });
            }
            try {
                const { createNotification } = await import("@/server/notifications/create");
                for (const member of presetMembers) {
                    const prefs = (member.notificationPrefs as Record<string, unknown> | null) ?? {};
                    if (prefs.calendar === false) continue;
                    const isReserve = createdPreset.find((entry) => entry.userId === member.userId)?.isReserve ?? false;
                    await createNotification(
                        member.userId,
                        "SYSTEM_INFO",
                        "Inscription à un événement",
                        `Tu as été inscrit${isReserve ? " en file d'attente" : ""} à l'événement « ${event.title} » par l'organisateur.`,
                        `/dashboard/${guildId}/calendar`,
                        guildId,
                        "EVENT",
                    );
                }
            } catch (notifyError) {
                logger.warn("[Calendar] notification des membres pré-inscrits échouée (non bloquant)", {
                    error: String(notifyError),
                });
            }
        }

        // Auto-publish if requested
        let discordSent = false;
        let discordError: string | null = null;
        if (publishOnDiscord) {
            const { publishDiscordEvent } = await import("@/server/calendar-service"); // Lazy import to avoid cycle
            const result = await publishDiscordEvent(guildId, event.id);
            if (result.success) {
                discordSent = true;
            } else {
                discordError = result.error || "Erreur de publication Discord";
                if (isCalendarChannelMissingError(result.error)) {
                    logger.warn("[Calendar] Auto-publish skipped (canal Discord non configuré):", result.error);
                } else {
                    logger.error("[Calendar] Auto-publish failed:", result.error);
                }
            }
        }


        // B13 (audit du 30/10/2026) : `revalidatePath` était appelé **deux fois** de suite.
        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, eventId: event.id, discordSent, discordError };
    } catch (error) {
        logger.error("[Calendar] createEvent Error:", error);
        return { success: false, error: "Erreur lors de la création de l'événement" };
    }
}

/**
 * Import a Kralamoure event from Metamob
 */
export async function importKralaEvent(guildId: string, kralaEvent: {
    id: number;
    event_datetime: string;
    server: { name: string };
    creator: string;
    description: string;
    participants_count?: number;
    character_count?: number;
}) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.canManageCalendar) return { success: false, error: "Permission requise: Gérer le calendrier" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const startDate = new Date(kralaEvent.event_datetime);
        if (isPastDay(startDate)) {
            return { success: false, error: "Impossible d'importer un événement sur un jour passé" };
        }
        const endDate = new Date(startDate.getTime() + 60 * 60 * 1000); // 1 hour duration default

        // ANTI-DUPLICATE (Improved): Check for duplicates within a 10-minute window instead of exact match
        const title = `Ouverture Kralamoure (${kralaEvent.server.name})`;
        const tenMins = 10 * 60 * 1000;
        const existing = await db.guildEvent.findFirst({
            where: {
                guildId: guildConfig.id,
                title: title,
                startDate: {
                    gte: new Date(startDate.getTime() - tenMins),
                    lte: new Date(startDate.getTime() + tenMins)
                },
                status: { not: "CANCELLED" }
            }
        });

        if (existing) {
            return { success: false, error: "Cet événement existe déjà dans le calendrier" };
        }

        const description = [
            `**Organisateur :** ${kralaEvent.creator}`,
            kralaEvent.description ? `\n${kralaEvent.description}` : "",
            `\nImporté depuis Metamob`
        ].join("\n");

        const event = await db.guildEvent.create({
            data: {
                guildId: guildConfig.id,
                title: title,
                description: description,
                type: "EVENT_GUILD", // Use a generic event type
                startDate: startDate,
                endDate: endDate,
                status: "PUBLISHED",
                creatorId: ctx.id!,
                recurrence: "UNIQUE",
                location: "Antre du Kralamoure Géant (-60, -8)",
                metadata: {
                    isKralamoure: true,
                    metamobId: kralaEvent.id,
                    serverName: kralaEvent.server.name,
                    metamobCreator: kralaEvent.creator,
                    metamobParticipantsCount: kralaEvent.participants_count || 0,
                    metamobCharacterCount: kralaEvent.character_count || 0,
                    metamobParticipants: [] // Will be populated below if possible
                }
            }
        });

        // Interrupteur « Agenda » (chantier N, lot N-4) : même annonce que pour un événement saisi
        // à la main — l'import Metamob crée un vrai événement d'agenda, il nourrit le flux.
        {
            const { emitGuildActivity } = await import("@/server/guild-activity-emit");
            await emitGuildActivity({
                guildId: guildConfig.id,
                profileId: ctx.id,
                kind: "events",
                entityId: event.id,
                detail: event.title,
            });
        }

        // Try to fetch participants immediately to populate metadata
        try {
            const { getExternalKralamoureDetails } = await import("@/server/actions/event-actions");
            const details = await getExternalKralamoureDetails(kralaEvent.id, guildId);

            if (details && details.participants) {
                await db.guildEvent.update({
                    where: { id: event.id },
                    data: {
                        metadata: {
                            ...(event.metadata as any),
                            metamobParticipants: details.participants
                        }
                    }
                });
            }
        } catch (err) {
            logger.error("[Calendar] Failed to fetch initial participants:", err);
        }

        revalidatePath(`/dashboard/${guildId}/calendar`);
        revalidatePath(`/dashboard/${guildId}/profile`); // Refresh le widget Kralamoure du profil si besoin

        return { success: true, eventId: event.id };
    } catch (error) {
        logger.error("[Calendar] importKralaEvent Error:", error);
        return { success: false, error: "Erreur lors de l'import" };
    }
}

/**
 * Get list of already imported Kralamoure event IDs
 */
export async function getImportedKralamoureIds(guildId: string): Promise<{ success: boolean; ids: number[] }> {
    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, ids: [] };

        const events = await db.guildEvent.findMany({
            where: {
                guildId: guildConfig.id,
                type: "EVENT_GUILD"
            },
            select: { metadata: true }
        });

        const importedIds = events
            .filter(e => {
                const meta = e.metadata as any;
                return meta?.isKralamoure === true && meta?.metamobId;
            })
            .map(e => (e.metadata as any).metamobId as number);

        return { success: true, ids: importedIds };
    } catch (error) {
        logger.error("[Calendar] getImportedKralamoureIds Error:", error);
        return { success: false, ids: [] };
    }
}

/**
 * Update an existing event
 */
export async function updateCalendarEvent(guildId: string, eventId: string, data: GuildEventInput) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    const validated = GuildEventSchema.safeParse(data);
    if (!validated.success) return { success: false, error: validated.error.issues[0].message };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { creatorId: true, type: true, discordMessageId: true, discordChannelId: true, startDate: true },
        });
        if (!event) return { success: false, error: "Événement introuvable" };
        // Règle partagée avec l'UI : créateur, gestionnaire du calendrier ou officier de raid
        // (sur un raid) ; promouvoir en raid ou modifier un raid exige toujours RAID_OFFICER.
        if (!canEditCalendarEvent(event, {
            id: ctx.id,
            isAdmin: ctx.isAdmin,
            canManageCalendar: ctx.canManageCalendar,
            canManageRaid: ctx.canManageRaid,
        }, validated.data.type)) {
            const targetRaid = event.type === "RAID_OFFICIAL" || validated.data.type === "RAID_OFFICIAL";
            if (targetRaid && !ctx.isAdmin && !ctx.canManageRaid) {
                return { success: false, error: "Permission requise: Gestion des Raids" };
            }
            return { success: false, error: "Seul le créateur de l'événement, un gestionnaire du calendrier ou un officier de raid peut le modifier." };
        }

        // Exclude virtual fields (le sondage de dates se modifie via son action dédiée)
        const { publishOnDiscord, missionIds, mentionRoleIds, creatorClass, memberProfileIds: _memberProfileIds, datePoll: _datePoll, ...updateData } = validated.data;
        if (isPastDay(updateData.startDate)) {
            return { success: false, error: "Impossible de déplacer un événement sur un jour passé." };
        }

        // Merge missionIds into metadata
        const existingEvent = await db.guildEvent.findUnique({ where: { id: eventId, guildId: guildConfig.id }, select: { metadata: true } });
        if (isAgendaMirror(existingEvent?.metadata)) return { success: false, error: MIRROR_READONLY_ERROR };
        const prevMeta = (existingEvent?.metadata as any) || {};
        const finalMetadata = {
            ...prevMeta,
            ...(updateData.metadata || {}),
            missionIds: missionIds || [],
            mentionRoleIds: mentionRoleIds || []
        };
        // Replanification : si la date change, le H-1 doit pouvoir repartir pour
        // la nouvelle échéance (sinon `raidReminderSentAt`/`eventReminderSentAt`
        // bloquerait à jamais le rappel du nouvel horaire).
        const prevStartMs = event.startDate ? new Date(event.startDate).getTime() : null;
        const nextStartMs = updateData.startDate ? new Date(updateData.startDate).getTime() : null;
        if (prevStartMs !== null && nextStartMs !== null && prevStartMs !== nextStartMs) {
            delete (finalMetadata as any).raidReminderSentAt;
            delete (finalMetadata as any).raidReminder24hSentAt;
            delete (finalMetadata as any).eventReminderSentAt;
        }

        await db.guildEvent.update({
            where: { id: eventId, guildId: guildConfig.id },
            data: {
                ...updateData,
                title: sanitizeInput(updateData.title),
                description: sanitizeInput(updateData.description || ""),
                location: sanitizeInput(updateData.location || ""),
                metadata: finalMetadata
            }
        });

        // Classe du créateur (édition) : seulement si elle CHANGE — une mule retirée du
        // profil ne doit pas faire échouer l'édition d'un autre champ. On met à jour SON
        // inscription si elle existe (jamais de création implicite ici).
        if (creatorClass !== undefined) {
            const mine = await db.eventParticipant.findFirst({
                where: { eventId, userId: ctx.id! },
                select: { id: true, classe: true },
            });
            if (mine) {
                const owned = resolveOwnedClass(
                    creatorClass,
                    await loadClassProfileByUserId(ctx.id!, guildId)
                );
                if (!owned.success) return { success: false, error: owned.error };
                if ((owned.classe ?? null) !== (mine.classe ?? null)) {
                    await db.eventParticipant.update({
                        where: { id: mine.id },
                        data: { classe: owned.classe },
                    });
                }
            }
        }

        // Sync Discord embed if the event was published on Discord
        if (event.discordMessageId && event.discordChannelId) {
            const { updateDiscordEventEmbed } = await import("@/server/calendar-service");
            updateDiscordEventEmbed(guildId, eventId).catch(err => logger.error("Background Embed Update Error:", err));
        }

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true };
    } catch (error) {
        logger.error("[Calendar] updateEvent Error:", error);
        return { success: false, error: "Erreur lors de la modification" };
    }
}

/**
 * Cancel an event (soft delete — status becomes CANCELLED)
 */
export async function cancelCalendarEvent(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { id: true, title: true, type: true, creatorId: true, status: true, metadata: true, discordChannelId: true, discordMessageId: true }
        });

        if (!event) return { success: false, error: "Événement introuvable" };
        if (event.status !== "PUBLISHED") return { success: false, error: "Seuls les événements publiés peuvent être annulés" };
        if (isAgendaMirror(event.metadata)) return { success: false, error: MIRROR_READONLY_ERROR };

        const canCancel = ctx.isAdmin || ctx.canManageCalendar || event.creatorId === ctx.id;
        if (!canCancel) {
            return { success: false, error: "Seul le créateur de l'événement ou un administrateur peut l'annuler." };
        }

        // Cleanup reminder messages — await allSettled : toutes les suppressions
        // doivent être tentées (best-effort) même si l'une échoue. On attend car
        // le runtime Next.js peut couper la Server Action avant la fin des promesses.
        const cancelMeta = (event.metadata as any) || {};
        const cancelReminders: ReminderMessageRef[] = cancelMeta.reminderMessages || [];
        await deleteReminderMessageRefs(cancelReminders);
        const cancelDeleteTasks: Promise<unknown>[] = [];
        if (event?.discordChannelId && event?.discordMessageId) {
            const { eventMessageKey } = await import("@/server/calendar-service");
            cancelDeleteTasks.push(deleteChannelMessage(event.discordChannelId, event.discordMessageId, eventMessageKey(eventId)).catch(() => false));
        }
        if (cancelDeleteTasks.length > 0) await Promise.allSettled(cancelDeleteTasks);

        await db.guildEvent.update({
            where: { id: eventId, guildId: guildConfig.id },
            data: { status: "CANCELLED" }
        });
        await closePostDatePollsForSource("CALENDAR_EVENT", eventId, { removeMessages: true }).catch(() => null);

        // D7 (décision du 31/10/2026) : l'annulation n'est plus **muette**. Chaque **inscrit**
        // reçoit une notification **dans le tableau de bord** — aucun DM, aucun message Discord :
        // l'embed du salon est supprimé juste au-dessus (B3). Fail-soft assumé : l'annulation est
        // faite ; une notification ratée est journalisée et ne défait pas l'acte.
        let notified = 0;
        try {
            const registered = await db.eventParticipant.findMany({
                where: { eventId, status: "REGISTERED" },
                select: { userId: true },
                take: 200,
            });
            const { createNotification } = await import("@/server/notifications/create");
            const notifyTitle = event.type === "RAID_OFFICIAL" ? "Raid annulé" : "Événement annulé";
            for (const participant of registered) {
                await createNotification(
                    participant.userId,
                    "SYSTEM_INFO",
                    notifyTitle,
                    `« ${event.title} » a été annulé par l'organisateur.`,
                    `/dashboard/${guildId}/calendar`,
                    guildId,
                    "EVENT",
                );
                notified++;
            }
        } catch (error) {
            logger.warn("[Calendar] cancelCalendarEvent : notifications non écrites", {
                eventId,
                error: String(error),
            });
        }

        // B7 (audit du 30/10/2026) : une annulation ne laissait aucune trace.
        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "EVENT_CANCELLED",
            targetType: "GUILD_EVENT",
            targetId: eventId,
            oldValue: { status: event.status },
            newValue: { status: "CANCELLED", notified },
        });

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true };
    } catch (error) {
        logger.error("[Calendar] cancelEvent Error:", error);
        return { success: false, error: "Erreur lors de l'annulation" };
    }
}

/**
 * **Stand-by** d'un événement calendrier (30/10/2026) — pause posée par le **créateur** ou
 * un **administrateur**.
 *
 * Contrat (`@/lib/group-standby`) : suspend le rappel H-24 / H-1, le rappel de clôture et
 * la **clôture d'office** ; les inscriptions restent ouvertes ; `paused` est idempotent.
 *
 * Un **miroir agenda** (DJ/Songes) est refusé : sa pause se pose sur le post d'origine, et
 * `syncDjMirror` / `syncSongesMirror` la recopie ici (une seule vérité).
 */
export async function setEventStandBy(
    guildId: string,
    eventId: string,
    paused: boolean,
    reason?: string
): Promise<{ success: boolean; error?: string }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    const limit = await rateLimit(`event-standby:${guildId}:${ctx.id ?? "anon"}`, 10, 60_000);
    if (!limit.success) {
        return {
            success: false,
            error: limit.error
                ? "Sécurité momentanément indisponible, réessayez."
                : "Trop de changements en peu de temps, réessayez plus tard.",
        };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findFirst({
            where: { id: eventId, guildId: guildConfig.id },
            select: { id: true, creatorId: true, status: true, metadata: true, standBy: true },
        });
        if (!event) return { success: false, error: "Événement introuvable" };
        if (isAgendaMirror(event.metadata)) return { success: false, error: MIRROR_READONLY_ERROR };

        if (!canToggleStandBy({
            isCreator: event.creatorId === ctx.id,
            isAdmin: Boolean(ctx.isAdmin || ctx.canManageCalendar),
        })) {
            return { success: false, error: "Seul le créateur de l'événement ou un administrateur peut le mettre en stand-by." };
        }
        if (event.status === "COMPLETED" || event.status === "CANCELLED") {
            return { success: false, error: "Un événement clôturé ou annulé ne peut pas être mis en stand-by." };
        }
        if (isStandByActive(event.standBy) === paused) return { success: true };

        if (paused) {
            const authorProfile = await db.userProfile.findFirst({
                where: { userId: ctx.id ?? "", guildId: guildConfig.id },
                select: { pseudoDofus: true, discordNickname: true },
            });
            const state = buildStandBy({
                at: new Date(),
                userId: ctx.id ?? "",
                name: authorProfile?.pseudoDofus || authorProfile?.discordNickname || ctx.name || "un membre",
            });
            if (!state) return { success: false, error: "Impossible d'identifier l'auteur de la pause." };
            await db.guildEvent.update({
                where: { id: eventId, guildId: guildConfig.id },
                data: { standBy: state as never },
            });
        } else {
            await db.guildEvent.update({
                where: { id: eventId, guildId: guildConfig.id },
                data: { standBy: Prisma.DbNull },
            });
        }

        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "EVENT_STANDBY",
            targetType: "GUILD_EVENT",
            targetId: eventId,
            metadata: {
                paused,
                byAdmin: Boolean(ctx.isAdmin || ctx.canManageCalendar),
                reason: (reason ?? "").slice(0, 300) || (paused ? "Mise en stand-by" : "Reprise"),
            },
        });

        try {
            const { updateDiscordEventEmbed } = await import("@/server/calendar-service");
            await updateDiscordEventEmbed(guildId, eventId);
        } catch (embedErr) {
            logger.warn("[setEventStandBy] refresh embed non bloquant", { error: embedErr });
        }

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true };
    } catch (error) {
        logger.error("[Calendar] setEventStandBy Error:", error);
        return { success: false, error: "Erreur lors du changement de stand-by" };
    }
}

/**
 * Delete an event (hard delete)
 */
export async function deleteCalendarEvent(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { id: true, creatorId: true, status: true, metadata: true, discordChannelId: true, discordMessageId: true }
        });

        if (!event) return { success: false, error: "Événement introuvable" };
        if (event.status === "COMPLETED") return { success: false, error: "Les événements clôturés sont conservés pour l'historique." };
        if (isAgendaMirror(event.metadata)) return { success: false, error: MIRROR_READONLY_ERROR };

        const canDelete = ctx.isAdmin || ctx.canManageCalendar || event.creatorId === ctx.id;
        if (!canDelete) {
            return { success: false, error: "Seul le créateur de l'événement ou un administrateur peut le supprimer." };
        }

        // Nettoyage des messages de rappel Discord (oubli initial : seul l'embed principal était supprimé).
        const deleteMeta = (event.metadata as any) || {};
        const deleteReminders: ReminderMessageRef[] = deleteMeta.reminderMessages || [];
        await deleteReminderMessageRefs(deleteReminders);
        const hardDeleteTasks: Promise<unknown>[] = [];
        if (event?.discordChannelId && event?.discordMessageId) {
            const { eventMessageKey } = await import("@/server/calendar-service");
            hardDeleteTasks.push(deleteChannelMessage(event.discordChannelId, event.discordMessageId, eventMessageKey(eventId)).catch(() => false));
        }
        if (hardDeleteTasks.length > 0) await Promise.allSettled(hardDeleteTasks);

        await closePostDatePollsForSource("CALENDAR_EVENT", eventId, { removeMessages: true }).catch(() => null);
        await db.guildEvent.delete({
            where: { id: eventId, guildId: guildConfig.id }
        });

        // B8 (audit du 30/10/2026) : une suppression ne laissait aucune trace.
        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "EVENT_DELETED",
            targetType: "GUILD_EVENT",
            targetId: eventId,
            oldValue: { status: event.status },
            newValue: { deleted: true },
        });

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true };
    } catch (error) {
        logger.error("[Calendar] deleteEvent Error:", error);
        return { success: false, error: "Erreur lors de la suppression" };
    }
}

/**
 * Publish an event (DRAFT -> PUBLISHED)
 */
export async function publishEvent(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.canManageCalendar) return { success: false, error: "Permission insuffisante" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        if (await isReadonlyMirror(guildId, eventId)) return { success: false, error: MIRROR_READONLY_ERROR };
        const { publishDiscordEvent } = await import("@/server/calendar-service");
        const result = await publishDiscordEvent(guildId, eventId);

        if (!result.success) {
            // Fallback: just update status if discord fails? 
            // Or fail? Better to fail or warn.
            // For now, if discord fails, we still mark as published but warn?
            // User requested premium experience, so failing might be better.
            // But let's at least mark it published so they don't get stuck.
            await db.guildEvent.update({
                where: { id: eventId, guildId: guildConfig.id },
                data: { status: "PUBLISHED" }
            });
            return { success: true, warning: "Publié mais erreur Discord: " + result.error };
        }

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true };
    } catch (error) {
        logger.error("[Calendar] publishEvent Error:", error);
        return { success: false, error: "Erreur lors de la publication" };
    }
}

/**
 * Complete an event (PUBLISHED -> COMPLETED) and distribute XP to registered participants
 */
export async function completeEvent(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            include: {
                participants: {
                    where: { status: { in: ["REGISTERED", "CONFIRMED"] } },
                    select: { userId: true, position: true }
                }
            }
        });

        if (!event) return { success: false, error: "Événement introuvable" };
        if (event.status === "COMPLETED") return { success: false, error: "Déjà terminé" };
        if (isAgendaMirror((event as any).metadata)) return { success: false, error: MIRROR_READONLY_ERROR };

        // B9 (audit du 30/10/2026) : ce chemin crédite **tous** les inscrits (+50 XP pour un raid)
        // sans sélection des présents — il contournait la clôture raid. Un raid n'a qu'une porte.
        const raidRoute = assertRaidClosureRoute(event.type);
        if (!raidRoute.ok) return { success: false, error: raidRoute.error };

        const canComplete = ctx.isAdmin || ctx.canManageCalendar || event.creatorId === ctx.id;
        if (!canComplete) {
            return { success: false, error: "Seul le créateur de l'événement ou un administrateur peut le clôturer." };
        }

        const xpReward = event.type === "RAID_OFFICIAL" ? 50 : 20;

        // Mark event as completed
        await db.guildEvent.update({
            where: { id: eventId },
            data: { status: "COMPLETED" }
        });
        await closePostDatePollsForSource("CALENDAR_EVENT", eventId, { removeMessages: true }).catch(() => null);

        // Close Discord message + cleanup reminder messages (attendu : le runtime Next
        // coupait les promesses non attendues). Purge partagée avec la passe de fond.
        const cleanupMeta = (event.metadata as any) || {};
        const reminderMessages: ReminderMessageRef[] = cleanupMeta.reminderMessages || [];
        await deleteReminderMessageRefs(reminderMessages);
        await deleteEventDiscordMessage({
            id: eventId,
            discordChannelId: event.discordChannelId,
            discordMessageId: event.discordMessageId,
        });

        // Distribute XP to all registered participants
        if (event.participants.length > 0) {
            const userIds = event.participants.map(p => p.userId);
            await db.userProfile.updateMany({
                where: {
                    userId: { in: userIds },
                    guildId: guildConfig.id
                },
                data: {
                    xp: { increment: xpReward }
                }
            });
        }

        // B6 (audit du 30/10/2026) : aucune trace de clôture n'existait, alors que bonus et marché en ont.
        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "EVENT_CLOSED",
            targetType: "GUILD_EVENT",
            targetId: eventId,
            oldValue: { status: event.status },
            newValue: { status: "COMPLETED", rewarded: event.participants.length, xpReward },
        });

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, participantsRewarded: event.participants.length, xpReward };
    } catch (error) {
        logger.error("[Calendar] completeEvent Error:", error);
        return { success: false, error: "Erreur lors de la clôture" };
    }
}

/**
 * Complete a RAID event with score and selective XP distribution (captain-driven)
 */
export async function completeRaidEvent(
    guildId: string,
    eventId: string,
    data: {
        score: string;
        presentUserIds: string[];
        /** Motif de chaque inscrit décoché — **obligatoire** dès qu'un inscrit n'est pas présent. */
        absences?: { userId: string; reason: RaidAbsenceReason }[];
    }
) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    // F5 (audit du 30/10/2026) : le score était **facultatif** (`data.score?.trim() || null`) ;
    // l'entrée est désormais bornée (Zod) et un score vide refuse la clôture — rien n'est écrit.
    const closure = validateRaidClosureInput({ score: data?.score, presentUserIds: data?.presentUserIds });
    if (!closure.ok) return { success: false, error: closure.error };
    const score = closure.score;
    const presentUserIds = closure.presentUserIds;

    // R1 (31/10/2026) : un inscrit décoché **doit** porter un motif. Sans ça, un oubli de clic
    // devenait un no-show dans le registre — exactement ce que ce lot devait empêcher.
    const absencesCheck = validateRaidAbsences(data?.absences);
    if (!absencesCheck.ok) return { success: false, error: absencesCheck.error };
    const absences = absencesCheck.absences;

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, raidRequireKamaDonation: true, raidKamaDonationThreshold: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: {
                id: true, creatorId: true, status: true, metadata: true,
                discordChannelId: true, discordMessageId: true,
                // R1 : le registre se construit sur les **inscrits**, résolus côté serveur —
                // jamais sur la liste envoyée par l'écran (qui pourrait créditer un non-inscrit).
                participants: { where: { status: { in: ["REGISTERED", "CONFIRMED"] } }, select: { userId: true } },
            }
        });

        if (!event) return { success: false, error: "Événement introuvable" };
        if (isAgendaMirror(event.metadata)) return { success: false, error: MIRROR_READONLY_ERROR };

        // Clôture **humaine** = `metadata.completedAt`. Un raid clôturé d'office par la
        // passe de fond (`closedBySystem`, sans `completedAt`) reste donc complétable :
        // c'est ce qui évite un raid définitivement « terminé » sans points.
        const existingMeta = (event.metadata as any) || {};
        if (existingMeta.completedAt) {
            return { success: false, error: "Déjà clôturé par le capitaine" };
        }

        // R1 (31/10/2026) : la clôture est un acte d'**officier** — `RAID_OFFICER`
        // (`canManageRaid`) et le **capitaine** du raid (`metadata.raidCaptainId`, posé par
        // `transferRaidLead`) s'ajoutent au créateur et aux administrateurs.
        const isRaidCaptain = (existingMeta.raidCaptainId as string | null | undefined) === ctx.id;
        const canComplete =
            ctx.isAdmin || ctx.canManageCalendar || ctx.canManageRaid || event.creatorId === ctx.id || isRaidCaptain;
        if (!canComplete) {
            return { success: false, error: "Seuls le capitaine du raid, un officier de raid ou un administrateur peuvent le clôturer." };
        }

        // R1 : registre complet (une ligne par inscrit) construit **avant** d'écrire quoi que ce
        // soit — un motif manquant ou un identifiant hors inscrits refuse la clôture entière.
        const presence = buildRaidPresenceRows({
            registeredUserIds: (event.participants ?? []).map((p) => p.userId),
            presentUserIds,
            absences,
        });
        if (!presence.ok) return { success: false, error: presence.error };

        // Calcul du coût en Kamas Violets (0 si le don est désactivé)
        const requireKamas = guildConfig.raidRequireKamaDonation ?? true;
        const purpleKamasCost = requireKamas ? ((guildConfig.raidKamaDonationThreshold ?? 3) * 10) : 0;

        // Save score + completion data in metadata (la clôture d'office éventuelle est
        // effacée : le capitaine reprend la main, `completedAt` devient le discriminant).
        // R1 : le registre est **réécrit** (rejouer une clôture après un undo ne laisse aucun
        // doublon) dans la **même transaction** que la clôture — jamais un raid clos sans
        // registre, jamais un registre orphelin d'une clôture annulée.
        await db.$transaction([
            db.raidPresence.deleteMany({ where: { eventId } }),
            db.raidPresence.createMany({
                data: presence.rows.map((row) => ({
                    guildId: guildConfig.id,
                    eventId,
                    userId: row.userId,
                    status: row.status,
                    recordedBy: ctx.id ?? null,
                })),
            }),
            db.guildEvent.update({
                where: { id: eventId },
                data: {
                    status: "COMPLETED",
                    metadata: {
                        ...stripSystemClosure(existingMeta),
                        raidScore: score,
                        raidPresentUserIds: presentUserIds,
                        raidPurpleKamasCost: purpleKamasCost,
                        completedAt: new Date().toISOString(),
                        completedBy: ctx.id
                    }
                }
            }),
        ]);
        await closePostDatePollsForSource("CALENDAR_EVENT", eventId, { removeMessages: true }).catch(() => null);

        // Close Discord message + cleanup reminder messages (même purge partagée que la
        // passe de fond : rappels outbox résolus par leur clé Redis + embed de publication).
        const cleanupMeta = (event.metadata as any) || {};
        const reminderMessages: ReminderMessageRef[] = cleanupMeta.reminderMessages || [];
        await deleteReminderMessageRefs(reminderMessages);
        await deleteEventDiscordMessage({
            id: eventId,
            discordChannelId: event.discordChannelId,
            discordMessageId: event.discordMessageId,
        });

        // Distribute XP + deduct Purple Kamas for present members (dynamic threshold + stored for undo)
        if (presentUserIds.length > 0) {
            await db.userProfile.updateMany({
                where: {
                    userId: { in: presentUserIds },
                    guildId: guildConfig.id
                },
                data: {
                    xp: { increment: 50 },
                    ...(purpleKamasCost > 0 ? { purpleKamasConsumed: { increment: purpleKamasCost } } : {})
                }
            });
        }

        // B6 (audit du 30/10/2026) : la clôture raid ne laissait aucune trace.
        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "RAID_CLOSED",
            targetType: "GUILD_EVENT",
            targetId: eventId,
            oldValue: { status: event.status, completedAt: existingMeta.completedAt ?? null },
            newValue: {
                score,
                presentCount: presence.present,
                purpleKamasCost,
                // R1 : la clôture dit aussi ce qu'elle a **constaté**, sans exposer de nom.
                absentCount: presence.absent,
                noShows: presence.noShows,
                warned: presence.warned,
                excused: presence.excused,
            },
        });

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, rewarded: presence.present, score, absent: presence.absent, noShows: presence.noShows };
    } catch (error) {
        logger.error("[Calendar] completeRaidEvent Error:", error);
        return { success: false, error: "Erreur lors de la clôture du raid" };
    }
}

/**
 * Undo a raid completion within 24h — refunds Purple Kamas and reverts to PUBLISHED
 */
export async function undoCompleteRaidEvent(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.canManageCalendar) return { success: false, error: "Permission insuffisante" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { id: true, creatorId: true, status: true, metadata: true, discordChannelId: true, discordMessageId: true }
        });

        if (!event) return { success: false, error: "Événement introuvable" };
        if (event.status !== "COMPLETED") return { success: false, error: "Le raid n'est pas clôturé" };

        // Fenêtre de 24 h : clôture du capitaine (`completedAt`) **ou** clôture d'office
        // (`systemClosedAt`). Un raid clôturé d'office n'a aucun remboursement à faire
        // (aucun présent, aucun Kamas consommé).
        const meta = (event.metadata as any) || {};
        const closedAt = meta.completedAt
            ? new Date(meta.completedAt)
            : (meta.systemClosedAt ? new Date(meta.systemClosedAt) : null);
        if (!closedAt || (Date.now() - closedAt.getTime()) > 24 * 60 * 60 * 1000) {
            return { success: false, error: "Délai de 24h dépassé. Vous ne pouvez plus annuler cette clôture." };
        }

        // Only the raid creator (initiateur) or someone with calendar management permission can undo
        if (event.creatorId !== ctx.id && !ctx.canManageCalendar) {
            return { success: false, error: "Seul l'initiateur du raid ou un gestionnaire du calendrier peut annuler la clôture." };
        }

        // Rembourse l'XP et les Kamas Violets **réellement** décomptés aux présents.
        // D2 (décision du 30/10/2026) : fail-closed — un raid clôturé **avant** l'enregistrement du
        // coût (`raidPurpleKamasCost`) n'a pas de montant connu : on rembourse **0** au lieu de
        // l'ancien repli `?? 30`, qui créditait une valeur inventée. Règle pure + testée.
        const presentUserIds: string[] = meta.raidPresentUserIds || [];
        const refund = resolveUndoRefundPurpleKamas(meta);
        const purpleKamasCost = refund.purpleKamasCost;
        if (presentUserIds.length > 0) {
            if (!refund.known) {
                logger.warn("[Calendar] undoCompleteRaidEvent : coût Kamas Violets inconnu (raid antérieur) — remboursement 0", {
                    eventId,
                });
            }
            await db.userProfile.updateMany({
                where: {
                    userId: { in: presentUserIds },
                    guildId: guildConfig.id
                },
                data: {
                    xp: { decrement: 50 },
                    ...(purpleKamasCost > 0 ? { purpleKamasConsumed: { decrement: purpleKamasCost } } : {}),
                }
            });
        }

        // R1 : le registre appartient à la clôture — la rouvrir l'**efface**, l'état d'avant
        // revient exactement (présences, points, Kamas, no-shows).
        const removedPresences = await db.raidPresence.deleteMany({ where: { eventId } });

        // F1/F2 (audit du 30/10/2026) : la clôture a **supprimé** l'embed et les rappels. Le undo se
        // contentait de PATCHer le message (mort) et laissait les marqueurs d'idempotence en place
        // ⇒ raid « fantôme », sans rappels. On rouvre avec des métadonnées propres.
        await db.guildEvent.update({
            where: { id: eventId },
            data: {
                status: "PUBLISHED",
                metadata: buildRaidUndoMetadata(meta, ctx.id ?? ""),
            }
        });

        // F1 : on **republie** dès que le raid avait un embed — jamais de PATCH sur un message mort.
        let discordRepublished = false;
        if (shouldRepublishAfterUndo(event)) {
            const { publishDiscordEvent } = await import("@/server/calendar-service");
            const published = await publishDiscordEvent(guildId, eventId);
            discordRepublished = published.success === true;
            if (!discordRepublished) {
                logger.warn("[Calendar] undoCompleteRaidEvent : republication Discord impossible", {
                    eventId,
                    error: published.error,
                });
            }
        }

        // B6 (audit du 30/10/2026) : aucune trace de l'annulation de clôture.
        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "RAID_CLOSURE_UNDONE",
            targetType: "GUILD_EVENT",
            targetId: eventId,
            oldValue: { score: meta.raidScore ?? null, presentCount: presentUserIds.length, purpleKamasCost, presenceRows: removedPresences.count },
            newValue: { status: "PUBLISHED", discordRepublished },
        });

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, refunded: presentUserIds.length, refundedPurpleKamas: purpleKamasCost, discordRepublished };
    } catch (error) {
        logger.error("[Calendar] completeRaidEvent Error:", error);
        return { success: false, error: "Erreur lors de la clôture du raid" };
    }
}

/** Ligne de présence vue par la **fiche membre** (staff) — un raid, un statut. */
export type MemberRaidPresenceRow = {
    eventId: string;
    eventTitle: string;
    eventDate: string;
    status: RaidPresenceStatus;
    recordedBy: string | null;
    updatedAt: string;
};

/** Vue staff d'un membre : ses présences de raid + son compteur 90 jours. */
export type MemberRaidPresence = {
    success: boolean;
    error?: string;
    rows?: MemberRaidPresenceRow[];
    summary?: RaidPresenceSummary;
    retentionDays?: number;
    /** `true` = l'appelant peut corriger un statut (officier de raid ou admin). */
    canCorrect?: boolean;
};

/**
 * Présences de raid **d'un membre**, lues depuis sa fiche (R1, décision D3 du 31/10/2026).
 *
 * Le registre n'est **pas** un objet du raid : on le consulte quand on gère un membre
 * (« a-t-il séché trois raids ce trimestre ? »), pas en clôturant. La garde est donc celle de
 * la gestion membre **ou** de l'officier de raid — et elle est re-vérifiée ici, jamais héritée
 * de la page. Isolation : tout est filtré par le `guildId` **résolu côté serveur**.
 */
export async function getMemberRaidPresence(guildId: string, userId: string): Promise<MemberRaidPresence> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!(ctx.isAdmin || ctx.canManageMembers || ctx.canManageRaid)) {
        return { success: false, error: "Permission insuffisante" };
    }
    const targetUserId = typeof userId === "string" ? userId.trim() : "";
    if (!targetUserId || targetUserId.length > 64) {
        return { success: false, error: "Membre invalide" };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const rows = await db.raidPresence.findMany({
            where: { guildId: guildConfig.id, userId: targetUserId },
            orderBy: { createdAt: "desc" },
            take: 50,
            select: {
                eventId: true,
                status: true,
                recordedBy: true,
                updatedAt: true,
                createdAt: true,
                event: { select: { title: true, startDate: true } },
            },
        });

        const cutoff = raidPresenceRetentionCutoff();
        const recent = rows.filter((row) => row.createdAt >= cutoff).map((row) => row.status);

        return {
            success: true,
            rows: rows.map((row) => ({
                eventId: row.eventId,
                eventTitle: row.event.title,
                eventDate: row.event.startDate.toISOString(),
                status: row.status,
                recordedBy: row.recordedBy ?? null,
                updatedAt: row.updatedAt.toISOString(),
            })),
            summary: summarizeRaidPresence(recent),
            retentionDays: RAID_PRESENCE_RETENTION_DAYS,
            canCorrect: ctx.isAdmin || ctx.canManageRaid,
        };
    } catch (error) {
        logger.error("[Calendar] getMemberRaidPresence Error:", error);
        return { success: false, error: "Registre illisible" };
    }
}

/**
 * Correction d'un statut de présence par un **officier** (R1) — auditée avant → après.
 *
 * ⚠️ Corriger le registre **ne rejoue pas** les points ni les Kamas Violets : c'est un constat,
 * pas un paiement. Pour repayer, on annule la clôture puis on la refait (undo + clôture).
 */
export async function correctRaidPresence(
    guildId: string,
    eventId: string,
    userId: string,
    status: RaidPresenceStatus,
) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!(ctx.isAdmin || ctx.canManageRaid)) return { success: false, error: "Permission insuffisante" };
    if (!(RAID_PRESENCE_STATUSES as readonly string[]).includes(status)) {
        return { success: false, error: "Statut de présence invalide." };
    }

    const limit = await rateLimit(`raid-presence:${guildId}:${ctx.id ?? "anon"}`, 20, 60_000);
    if (!limit.success) {
        return {
            success: false,
            error: limit.error
                ? "Sécurité momentanément indisponible, réessayez."
                : "Trop de corrections en peu de temps, réessayez plus tard.",
        };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { id: true },
        });
        if (!event) return { success: false, error: "Événement introuvable" };

        const existing = await db.raidPresence.findUnique({
            where: { eventId_userId: { eventId, userId } },
            select: { status: true, guildId: true },
        });
        if (!existing || existing.guildId !== guildConfig.id) {
            return { success: false, error: "Aucune présence à corriger pour ce membre." };
        }
        if (existing.status === status) return { success: true, unchanged: true };

        // Garde d'état dans le `WHERE` : deux officiers qui corrigent en même temps ne
        // s'écrasent pas silencieusement.
        const updated = await db.raidPresence.updateMany({
            where: { eventId, userId, guildId: guildConfig.id, status: existing.status },
            data: { status, recordedBy: ctx.id ?? null },
        });
        if (updated.count === 0) {
            return { success: false, error: "La présence a changé entre-temps : rechargez le registre." };
        }

        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "RAID_PRESENCE_CORRECTED",
            targetType: "GUILD_EVENT",
            targetId: eventId,
            oldValue: { status: existing.status },
            newValue: { status },
        });

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, from: existing.status, to: status };
    } catch (error) {
        logger.error("[Calendar] correctRaidPresence Error:", error);
        return { success: false, error: "Correction impossible" };
    }
}

export type EventAttendanceEntry = {
    userId: string;
    displayName: string;
    avatar: string | null;
    status: RaidPresenceStatus;
    onVacation: boolean;
};

/**
 * Feuille de présence d'un événement calendrier (Lot 2 sans politique anti no-show).
 * Accessible au **staff** (`isAdmin || canManageCalendar || canManageRaid`) ET au **créateur**
 * de l'événement (`event.creatorId === ctx.id`).
 */
export async function getEventAttendanceSheet(
    guildId: string,
    eventId: string,
): Promise<{
    success: boolean;
    error?: string;
    data?: {
        eventTitle: string;
        eventDate: string;
        attendanceTracked: boolean;
        entries: EventAttendanceEntry[];
    };
}> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    const cleanEventId = typeof eventId === "string" ? eventId.trim() : "";
    if (!cleanEventId || cleanEventId.length > 64) return { success: false, error: "Événement invalide" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: cleanEventId, guildId: guildConfig.id },
            select: {
                id: true,
                title: true,
                startDate: true,
                creatorId: true,
                type: true,
                metadata: true,
                participants: {
                    where: { status: { in: ["REGISTERED", "CONFIRMED"] } },
                    select: {
                        userId: true,
                        user: {
                            select: {
                                name: true,
                                image: true,
                                profiles: {
                                    where: { guildId: guildConfig.id },
                                    take: 1,
                                    select: {
                                        pseudoDofus: true,
                                        discordNickname: true,
                                        vacationStart: true,
                                        vacationEnd: true,
                                    },
                                },
                            },
                        },
                    },
                },
                raidPresences: {
                    select: { userId: true, status: true },
                },
            },
        });
        if (!event) return { success: false, error: "Événement introuvable" };
        if (isAgendaMirror(event.metadata)) return { success: false, error: MIRROR_READONLY_ERROR };

        const canAccess =
            ctx.isAdmin || ctx.canManageCalendar || ctx.canManageRaid || event.creatorId === ctx.id;
        if (!canAccess) {
            return { success: false, error: "Réservé au créateur de l'événement ou au staff." };
        }

        const existingByUser = new Map(event.raidPresences.map((p) => [p.userId, p.status]));
        const meta = (event.metadata as Record<string, unknown> | null) ?? {};

        const entries: EventAttendanceEntry[] = event.participants.map((p) => {
            const prof = p.user?.profiles?.[0];
            const onVacation = isUserOnVacationAt(prof?.vacationStart, prof?.vacationEnd, event.startDate);
            const saved = existingByUser.get(p.userId);
            return {
                userId: p.userId,
                displayName: prof?.pseudoDofus || prof?.discordNickname || p.user?.name || "Membre",
                avatar: p.user?.image ?? null,
                status: saved ?? (onVacation ? "EXCUSE" : "PRESENT"),
                onVacation,
            };
        });

        return {
            success: true,
            data: {
                eventTitle: event.title,
                eventDate: event.startDate.toISOString(),
                attendanceTracked: Boolean(meta.attendanceTracked) || event.type === "RAID_OFFICIAL",
                entries,
            },
        };
    } catch (error) {
        logger.error("[Calendar] getEventAttendanceSheet Error:", error);
        return { success: false, error: "Feuille de présence indisponible" };
    }
}

/**
 * Enregistre la feuille de présence d'un événement calendrier (réutilise `RaidPresence`,
 * zéro migration). Accessible au staff OU au créateur de l'événement.
 */
export async function recordEventAttendance(
    guildId: string,
    eventId: string,
    rows: { userId: string; status: RaidPresenceStatus }[],
): Promise<{ success: boolean; error?: string; saved?: number }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    const cleanEventId = typeof eventId === "string" ? eventId.trim() : "";
    if (!cleanEventId || cleanEventId.length > 64) return { success: false, error: "Événement invalide" };
    if (!Array.isArray(rows) || rows.length > 100) return { success: false, error: "Liste invalide" };

    const limit = await rateLimit(`event-attendance:${guildId}:${ctx.id ?? "anon"}`, 20, 60_000);
    if (!limit.success) {
        return { success: false, error: "Trop de requêtes — réessayez dans une minute." };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: cleanEventId, guildId: guildConfig.id },
            select: {
                id: true,
                creatorId: true,
                metadata: true,
                participants: {
                    where: { status: { in: ["REGISTERED", "CONFIRMED"] } },
                    select: { userId: true },
                },
            },
        });
        if (!event) return { success: false, error: "Événement introuvable" };
        if (isAgendaMirror(event.metadata)) return { success: false, error: MIRROR_READONLY_ERROR };

        const canAccess =
            ctx.isAdmin || ctx.canManageCalendar || ctx.canManageRaid || event.creatorId === ctx.id;
        if (!canAccess) {
            return { success: false, error: "Réservé au créateur de l'événement ou au staff." };
        }

        const allowedUserIds = new Set(event.participants.map((p) => p.userId));
        const presentUserIds: string[] = [];
        const absences: { userId: string; reason: RaidAbsenceReason }[] = [];

        for (const row of rows) {
            if (!allowedUserIds.has(row.userId)) continue;
            if (!(RAID_PRESENCE_STATUSES as readonly string[]).includes(row.status)) {
                return { success: false, error: "Statut de présence invalide." };
            }
            if (row.status === "PRESENT") presentUserIds.push(row.userId);
            else absences.push({ userId: row.userId, reason: row.status });
        }

        const existingMeta = (event.metadata as Record<string, unknown> | null) ?? {};
        const validRows = [
            ...presentUserIds.map((userId) => ({ userId, status: "PRESENT" as RaidPresenceStatus })),
            ...absences.map((a) => ({ userId: a.userId, status: a.reason as RaidPresenceStatus })),
        ];

        await db.$transaction([
            db.raidPresence.deleteMany({ where: { eventId: cleanEventId, guildId: guildConfig.id } }),
            ...(validRows.length > 0
                ? [
                      db.raidPresence.createMany({
                          data: validRows.map((row) => ({
                              guildId: guildConfig.id,
                              eventId: cleanEventId,
                              userId: row.userId,
                              status: row.status,
                              recordedBy: ctx.id ?? null,
                          })),
                      }),
                  ]
                : []),
            db.guildEvent.update({
                where: { id: cleanEventId },
                data: {
                    metadata: {
                        ...existingMeta,
                        attendanceTracked: true,
                    },
                },
            }),
        ]);

        const { createAuditLog } = await import("./audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.id ?? "",
            actorName: ctx.name || "Membre",
            action: "EVENT_ATTENDANCE_RECORDED",
            targetType: "GUILD_EVENT",
            targetId: cleanEventId,
            newValue: {
                present: presentUserIds.length,
                absent: absences.length,
            },
        });

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, saved: validRows.length };
    } catch (error) {
        logger.error("[Calendar] recordEventAttendance Error:", error);
        return { success: false, error: "Enregistrement impossible" };
    }
}

/**
 * Transfer Raid Lead (Captain) to a registered participant
 */
export async function transferRaidLead(
    guildId: string,
    eventId: string,
    targetUserId: string
) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            include: {
                participants: { select: { userId: true } }
            }
        });

        if (!event) return { success: false, error: "Événement introuvable" };

        const isCurrentLead = event.creatorId === ctx.id;
        const meta = (event.metadata as any) || {};
        const isCaptain = meta.raidCaptainId === ctx.id;

        if (!isCurrentLead && !isCaptain && !ctx.isAdmin && !ctx.canManageCalendar) {
            return { success: false, error: "Seul le Lead actuel du Raid ou un administrateur peut transférer le Lead." };
        }

        const isTargetRegistered = event.participants.some(p => p.userId === targetUserId);
        if (!isTargetRegistered) {
            return { success: false, error: "Le nouveau Lead doit être inscrit à l'événement." };
        }

        const targetUser = await db.user.findUnique({
            where: { id: targetUserId },
            select: { name: true, profiles: { where: { guildId: guildConfig.id }, select: { discordNickname: true, pseudoDofus: true } } }
        });

        const newCaptainName = targetUser?.profiles[0]?.discordNickname || targetUser?.profiles[0]?.pseudoDofus || targetUser?.name || "Membre";

        await db.guildEvent.update({
            where: { id: eventId },
            data: {
                creatorId: targetUserId,
                metadata: {
                    ...meta,
                    raidCaptain: newCaptainName,
                    raidCaptainId: targetUserId
                }
            }
        });

        const { updateDiscordEventEmbed } = await import("@/server/calendar-service");
        updateDiscordEventEmbed(guildId, eventId).catch(err => logger.error("Background Embed Update Error:", err));

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, newCaptainName };
    } catch (error) {
        logger.error("[Calendar] transferRaidLead Error:", error);
        return { success: false, error: "Erreur lors du transfert de Lead" };
    }
}


// ============================================
// REGISTRATION ACTIONS
// ============================================

/**
 * Register for an event
 */
export async function registerForEvent(
    guildId: string,
    eventId: string,
    data?: z.infer<typeof RegisterEventSchema>
) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Membre requis" };
    // Fail-closed : même gate que la page calendrier (`canViewCalendar` =
    // `community:access` + module actif) et que le bouton Discord. Sans ça, un
    // membre sans rôle pouvait s'inscrire depuis le site alors que le dashboard
    // lui refusait l'accès (03/10/2026).
    if (!(ctx as any).canViewCalendar) return { success: false, error: "Accès calendrier requis" };

    try {
        if (await isReadonlyMirror(guildId, eventId)) return { success: false, error: MIRROR_READONLY_ERROR };
        const { processRegistration } = await import("@/server/calendar-service");
        return await processRegistration(guildId, eventId, ctx.id!, data);
    } catch (error) {
        logger.error("[Calendar] registerForEvent Error:", error);
        return { success: false, error: "Erreur lors de l'inscription" };
    }
}

const OrganizerAddParticipantSchema = z.object({
    targetProfileId: z.string().min(1).max(64),
    classe: z.string().trim().max(30).optional(),
});

/**
 * **Inscriptions par le créateur** — le créateur de l'événement (ou un gestionnaire
 * du calendrier, capitaine seul pour un raid officiel) inscrit un autre membre d'office.
 *
 * Réutilise `processRegistration` : mêmes règles que l'inscription directe (places
 * REGISTERED + CONFIRMED, file d'attente RESERVE, contrôle RAID_MEMBER / rôles / kamas,
 * embed Discord rafraîchi). Isolation guilde sur l'événement ET sur le profil cible,
 * miroir agenda refusé (lecture seule), Zod borné, rate limit Redis.
 */
export async function registerMemberByOrganizer(
    guildId: string,
    eventId: string,
    targetProfileId: string,
    data?: { classe?: string }
) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Membre requis" };
    if (!(ctx as any).canViewCalendar) return { success: false, error: "Accès calendrier requis" };

    const parsed = OrganizerAddParticipantSchema.safeParse({
        targetProfileId,
        classe: data?.classe,
    });
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const limiter = await rateLimit(`event-organizer-add:${guildId}:${ctx.id ?? "anon"}`, 20, 60_000);
    if (!limiter.success) {
        return { success: false, code: "RATE_LIMITED", error: "Trop de requêtes, réessaie dans un instant." };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { creatorId: true, type: true },
        });
        if (!event) return { success: false, error: "Événement introuvable" };

        const isCreator = event.creatorId === ctx.id;
        // Créateur, admin ou gestionnaire calendrier — y compris sur un raid officiel
        // (demande user : un admin doit pouvoir inscrire partout, pas seulement sur ses posts).
        if (!isCreator && !ctx.isAdmin && !ctx.canManageCalendar) {
            return {
                success: false,
                error: "Seul le créateur de l'événement ou un administrateur peut inscrire un participant.",
            };
        }

        if (await isReadonlyMirror(guildId, eventId)) {
            return { success: false, error: MIRROR_READONLY_ERROR };
        }

        const target = await db.userProfile.findFirst({
            where: { id: parsed.data.targetProfileId, guildId: guildConfig.id, status: "ACTIVE" },
            select: { userId: true },
        });
        if (!target?.userId) return { success: false, error: "Membre introuvable dans cette guilde" };

        const { processRegistration } = await import("@/server/calendar-service");
        const outcome = await processRegistration(
            guildId,
            eventId,
            target.userId,
            parsed.data.classe ? { classe: parsed.data.classe } : undefined
        );
        if (outcome.success) revalidatePath(`/dashboard/${guildId}/calendar`);
        return outcome;
    } catch (error) {
        logger.error("[Calendar] registerMemberByOrganizer Error:", error);
        return { success: false, error: "Erreur lors de l'inscription" };
    }
}

/**
 * Liste légère des membres actifs de la guilde pour le sélecteur « Inscrire un membre »
 * du calendrier (nom d'affichage public uniquement, jamais le nom de compte).
 */
export async function getCalendarGuildMembersForRegistration(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !(ctx as any).canViewCalendar) {
        return {
            success: false,
            error: "Accès refusé",
            data: [] as Array<{ id: string; userId: string; name: string; image: string | null; classes: string[] }>,
        };
    }
    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable", data: [] };

        const profiles = await db.userProfile.findMany({
            where: { guildId: guildConfig.id, status: "ACTIVE" },
            select: {
                id: true,
                userId: true,
                discordNickname: true,
                pseudoDofus: true,
                classe: true,
                altPseudos: true,
                user: { select: { image: true } },
            },
            orderBy: { pseudoDofus: "asc" },
        });
        return {
            success: true,
            data: profiles.map((p) => ({
                id: p.id,
                userId: p.userId,
                name: getDisplayName({
                    discordNickname: p.discordNickname,
                    pseudoDofus: p.pseudoDofus,
                }),
                image: p.user.image,
                // Seules les classes (icônes + choix) — jamais les pseudos des mules.
                classes: getUserAllowedClasses(p),
            })),
        };
    } catch (error) {
        logger.error("[Calendar] getCalendarGuildMembersForRegistration Error:", error);
        return { success: false, error: "Erreur serveur", data: [] };
    }
}

/**
 * Change **ma** classe d'inscription depuis le site (dashboard).
 *
 * Même règle serveur que le menu classe Discord (`updateRegistrationClass`) :
 * mise à jour si je suis inscrit, sinon inscription avec cette classe. Aucune garde
 * « créateur » : l'organisateur change SA classe comme n'importe quel inscrit.
 * Une valeur vide efface la classe choisie (le profil reprend la main à l'affichage).
 */
export async function updateMyRegistrationClass(guildId: string, eventId: string, classe: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Membre requis" };
    if (!(ctx as any).canViewCalendar) return { success: false, error: "Accès calendrier requis" };
    try {
        if (await isReadonlyMirror(guildId, eventId)) return { success: false, error: MIRROR_READONLY_ERROR };
        const raw = (classe ?? "").trim().slice(0, 30);
        // Classe FACULTATIVE : une valeur inconnue reste un refus explicite (jamais écrit).
        const { matchDispatchClass } = await import("@/server/discord-class-dispatch");
        const matched = raw ? matchDispatchClass(raw) : "";
        if (matched === null) return { success: false, error: "Classe inconnue" };

        const { updateRegistrationClass } = await import("@/server/calendar-service");
        const outcome = await updateRegistrationClass(guildId, eventId, ctx.id!, matched);
        if (outcome.success) revalidatePath(`/dashboard/${guildId}/calendar`);
        return outcome;
    } catch (error) {
        logger.error("[Calendar] updateMyRegistrationClass Error:", error);
        return { success: false, error: "Erreur lors du changement de classe" };
    }
}

/**
 * Unregister from an event
 */
export async function unregisterFromEvent(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Membre requis" };
    if (!(ctx as any).canViewCalendar) return { success: false, error: "Accès calendrier requis" };

    try {
        if (await isReadonlyMirror(guildId, eventId)) return { success: false, error: MIRROR_READONLY_ERROR };
        const { processUnregistration } = await import("@/server/calendar-service");
        return await processUnregistration(guildId, eventId, ctx.id!);
    } catch (error) {
        logger.error("[Calendar] unregisterFromEvent Error:", error);
        return { success: false, error: "Erreur lors de la désinscription" };
    }
}

/**
 * Remove/Kick a participant from an event (admin or event creator only)
 */
export async function kickParticipant(guildId: string, eventId: string, targetUserId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { creatorId: true, type: true, metadata: true }
        });
        if (!event) return { success: false, error: "Événement introuvable" };

        const isCreator = event.creatorId === ctx.id;

        // SECURITY: For RAID_OFFICIAL, only the current captain (creatorId) can kick
        if (event.type === "RAID_OFFICIAL" && !isCreator) {
            return { success: false, error: "Seul le capitaine du raid peut exclure un participant." };
        }

        // Perms: Admin, has calendar manage perm, or is creator
        if (!isCreator && !ctx.canManageCalendar) {
            return { success: false, error: "Seul le créateur de l'événement ou un administrateur peut exclure un participant." };
        }

        const participant = await db.eventParticipant.findUnique({
            where: { eventId_userId: { eventId, userId: targetUserId } }
        });
        if (!participant) return { success: false, error: "Participant introuvable" };

        const wasRegistered = participant.status === "REGISTERED";

        await db.eventParticipant.delete({
            where: { id: participant.id }
        });
        await removePostDatePollVotesForUser("CALENDAR_EVENT", eventId, targetUserId, guildConfig.id).catch(() => null);

        // Promote first reserve if a registered participant was kicked
        if (wasRegistered) {
            const firstReserve = await db.eventParticipant.findFirst({
                where: { eventId, status: "RESERVE" },
                orderBy: { position: "asc" }
            });

            if (firstReserve) {
                await db.eventParticipant.update({
                    where: { id: firstReserve.id },
                    data: {
                        status: "REGISTERED",
                        promotedAt: new Date()
                    }
                });
            }
        }

        // Reorder positions
        await reorderParticipants(eventId);

        // Update Discord embed
        const { updateDiscordEventEmbed } = await import("@/server/calendar-service");
        updateDiscordEventEmbed(guildId, eventId).catch(err => logger.error("Background Embed Update Error:", err));

        revalidatePath(`/dashboard/${guildId}/calendar`);
        revalidatePath(`/dashboard/${guildId}`, "layout");
        return { success: true };
    } catch (error) {
        logger.error("[Calendar] kickParticipant Error:", error);
        return { success: false, error: "Erreur lors de l'expulsion du participant" };
    }
}

/**
 * TransferRaidCaptaincy — Permet au capitaine d'un raid de transférer le capitanat à un participant inscrit.
 */
export async function transferRaidCaptaincy(guildId: string, eventId: string, newCaptainUserId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: { creatorId: true, type: true, metadata: true }
        });
        if (!event) return { success: false, error: "Événement introuvable" };
        if (event.type !== "RAID_OFFICIAL") return { success: false, error: "Seuls les raids peuvent transférer le capitanat" };
        if (event.creatorId !== ctx.id) return { success: false, error: "Seul le capitaine actuel peut transférer le capitanat" };

        // Verify new captain is a registered participant
        const participant = await db.eventParticipant.findUnique({
            where: { eventId_userId: { eventId, userId: newCaptainUserId } },
            select: { status: true }
        });
        if (!participant || participant.status !== "REGISTERED") {
            return { success: false, error: "Le nouveau capitaine doit être un participant inscrit au raid." };
        }

        // Update creatorId and store previous creator for permission continuity
        await db.guildEvent.update({
            where: { id: eventId },
            data: {
                creatorId: newCaptainUserId,
                metadata: {
                    ...(event.metadata as any),
                    previousCreatorId: event.creatorId, // Keep old creator's kick rights
                    raidCaptain: undefined // Clear the text-based captain field if it existed
                }
            }
        });

        // Update Discord embed
        const { updateDiscordEventEmbed } = await import("@/server/calendar-service");
        updateDiscordEventEmbed(guildId, eventId).catch(err => logger.error("Background Embed Update Error:", err));

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, message: "Capitanat transféré avec succès !" };
    } catch (error) {
        logger.error("[Calendar] transferRaidCaptaincy Error:", error);
        return { success: false, error: "Erreur lors du transfert du capitanat" };
    }
}


// ============================================
// HELPER FUNCTIONS
// ============================================

async function reorderParticipants(eventId: string) {
    const participants = await db.eventParticipant.findMany({
        where: { eventId },
        orderBy: { position: "asc" }
    });

    for (let i = 0; i < participants.length; i++) {
        await db.eventParticipant.update({
            where: { id: participants[i].id },
            data: { position: i + 1 }
        });
    }
}

// ============================================
// REMINDER ACTIONS
// ============================================


/**
 * Send reminder notifications to all participants
 * Also sends a Discord reminder embed if configured
 * Only event creator or admin can trigger
 * @param pingRoleId - Optional role ID to mention (use "everyone" for @everyone)
 * @param opts.onlyAbsentFromVoice - quand true (défaut), les pings Discord des
 * inscrits sont filtrés aux absents du vocal (« suivre le capitaine »).
 */
export async function sendEventReminder(
    guildId: string,
    eventId: string,
    pingRoleId?: string,
    opts?: { onlyAbsentFromVoice?: boolean }
) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    // Rate limit anti-spam sur les rappels manuels (fail-closed 429).
    const rl = await rateLimit(`reminder:${ctx.id}:${eventId}`, 3, 10 * 60 * 1000);
    if (!rl.success) return { success: false, error: "Trop de rappels. Réessaie dans quelques minutes." };

    const onlyAbsentFromVoice = opts?.onlyAbsentFromVoice !== false;

    try {
        const event = await db.guildEvent.findUnique({
            where: { id: eventId },
            include: {
                participants: {
                    // Même population que le rappel automatique (`raid-reminder-service`) :
                    // un inscrit passé en CONFIRMED doit être pingé et notifié lui aussi.
                    where: { status: { in: ["REGISTERED", "CONFIRMED", "RESERVE"] } },
                    include: { user: { select: { id: true, name: true } } }
                }
            }
        });

        if (!event) return { success: false, error: "Événement introuvable" };

        // Stand-by (30/10/2026) : la pause suspend AUSSI les rappels **manuels**.
        // Les passes automatiques (`raid-reminder-service`, `event-reminder-service`)
        // skippent déjà ; sans cette garde, le bouton serait un faux silence.
        if (isStandByActive(event.standBy)) {
            return { success: false, error: "Cet événement est en stand-by : reprends-le avant d'envoyer un rappel." };
        }

        const isRaid = event.type === "RAID_OFFICIAL";

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                id: true,
                name: true,
                calendarNotifyChannelId: true,
                calendarPingRoleIds: true,
                raidNotifyChannelId: true,
                raidPingRoleIds: true,
                raidGigalodonNotifyChannelId: true,
                raidSanctuaireNotifyChannelId: true
            }
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const meta = event.metadata as any;
        let targetChannelId = guildConfig.calendarNotifyChannelId;
        if (isRaid) {
            if (meta?.raidType === "gigalodon") {
                targetChannelId = guildConfig.raidGigalodonNotifyChannelId || guildConfig.raidNotifyChannelId;
            } else if (meta?.raidType === "jardin") {
                targetChannelId = guildConfig.raidSanctuaireNotifyChannelId || guildConfig.raidNotifyChannelId;
            } else {
                targetChannelId = guildConfig.raidNotifyChannelId;
            }
        }

        const allowedRoleIds: string[] = isRaid
            ? guildConfig.raidPingRoleIds
            : guildConfig.calendarPingRoleIds;

        // SECURITY: Validate pingRoleId against the admin-configured whitelist
        if (pingRoleId && pingRoleId !== "everyone") {
            if (!allowedRoleIds.includes(pingRoleId)) {
                return { success: false, error: "Ce rôle n'est pas autorisé pour les rappels de calendrier" };
            }
        }
        // Block @everyone unless explicitly whitelisted via special sentinel value
        if (pingRoleId === "everyone" && !allowedRoleIds.includes("everyone")) {
            return { success: false, error: "@everyone n'est pas autorisé pour les rappels de calendrier" };
        }

        // Check permission: must be creator or have calendar management
        if (event.creatorId !== ctx.id && !ctx.canManageCalendar) {
            return { success: false, error: "Seul l'organisateur peut envoyer des rappels" };
        }

        // Check if already reminded recently (within 30 min)
        if (event.lastRemindedAt) {
            const minsSinceReminder = (Date.now() - event.lastRemindedAt.getTime()) / 60000;
            if (minsSinceReminder < 30) {
                return { success: false, error: `Rappel déjà envoyé il y a ${Math.round(minsSinceReminder)} minutes` };
            }
        }

        // Import notification helper
        const { createNotification } = await import("@/server/notifications/create");

        // Format moment — use relative time (locale-independent) for notifications
        // and Discord dynamic timestamps <t:...> for the embed (local timezone per viewer)
        const { formatDistanceToNow } = await import("date-fns");
        const { fr } = await import("date-fns/locale");
        const eventDate = new Date(event.startDate);
        const timeUntil = formatDistanceToNow(eventDate, { locale: fr, addSuffix: false });
        const startTs = Math.floor(eventDate.getTime() / 1000);
        const endTs = event.endDate ? Math.floor(new Date(event.endDate).getTime() / 1000) : startTs;

        // Send in-app notifications to all participants (relative time — works for every timezone)
        let sentCount = 0;
        for (const participant of event.participants) {
            await createNotification(
                participant.user.id,
                "SYSTEM_INFO",
                `🔔 Rappel: ${event.title}`,
                `L'événement commence bientôt (${timeUntil}). N'oublie pas de te connecter !`,
                `/dashboard/${guildId}/calendar`,
                guildId,
                "EVENT",
            );
            sentCount++;
        }

        // Send Discord reminder (embed only — no role ping unless explicitly requested)
        let discordSent = false;
        let voicePinged = 0;
        let voiceSkipped = 0;
        if (targetChannelId) {
            // Validate channel belongs to guild
            const { validateChannelBelongsToGuild, sendChannelMessage } = await import("@/server/discord");
            const isValidChannel = await validateChannelBelongsToGuild(targetChannelId, guildId);

            if (isValidChannel) {
                // Get type config for emoji and color
                const typeConfigs: Record<string, { emoji: string; color: number }> = {
                    RAID_OFFICIAL: { emoji: "⚔️", color: 0xef4444 },
                    EVENT_GUILD: { emoji: "🎉", color: 0x8b5cf6 },
                    SESSION_MISSIONS: { emoji: "🎯", color: 0x3b82f6 },
                    SORTIE_FARM: { emoji: "🌾", color: 0x22c55e },
                    ALMANAX_BONUS: { emoji: "✨", color: 0xf59e0b },
                    GUILD_MISSION: { emoji: "📋", color: 0x06b6d4 },
                    SONGES_RUN: { emoji: "🌙", color: 0x6366f1 },
                    DUNGEON_FARM: { emoji: "🏰", color: 0xec4899 },
                    SOCIAL: { emoji: "🍻", color: 0xf97316 },
                    OFFICIAL_RESET: { emoji: "🔄", color: 0x64748b },
                    OTHERS: { emoji: "📅", color: 0x9333ea }
                };

                const typeConfig = typeConfigs[event.type] || typeConfigs.OTHERS;

                // Use Discord dynamic timestamps <t:...> → displayed in each viewer's local timezone
                const dateStr = `<t:${startTs}:D>`;
                const timeStr = `<t:${startTs}:t> - <t:${endTs}:t> (<t:${startTs}:R>)`;

                // Build mention content
                let mentionContent = "";
                if (pingRoleId) {
                    if (pingRoleId === "everyone") {
                        mentionContent = "@everyone";
                    } else {
                        mentionContent = `<@&${pingRoleId}>`;
                    }
                }

                // Build mention content (rôle optionnel + inscrits & créateur).
                // Même contrat pour tous les événements (raids, donjons, quêtes, songes) :
                // inscrits (REGISTERED + CONFIRMED) + organisateur (créateur de l'événement).
                const targetUserIds = Array.from(new Set([
                    ...event.participants
                        .filter(p => p.status === "REGISTERED" || (p as any).status === "CONFIRMED")
                        .map(p => p.userId),
                    event.creatorId
                ].filter(Boolean)));

                if (targetUserIds.length > 0) {
                    const accounts = await db.account.findMany({
                        where: {
                            userId: { in: targetUserIds },
                            provider: "discord"
                        },
                        select: {
                            userId: true,
                            providerAccountId: true
                        }
                    });

                    let discordIds = accounts.map(acc => acc.providerAccountId);
                    if (onlyAbsentFromVoice && discordIds.length > 0) {
                        const captainAccount = accounts.find(a => a.userId === event.creatorId);
                        const { splitByVoice } = await import("@/server/voice-reminder-service");
                        const split = await splitByVoice(guildId, discordIds, captainAccount?.providerAccountId ?? null);
                        discordIds = split.absentDiscordIds;
                        voiceSkipped = split.presentCount;
                    }

                    const { buildRaidReminderMentions } = await import("@/lib/raid-reminder");
                    const discordPings = buildRaidReminderMentions(discordIds);
                    voicePinged = discordPings ? discordPings.split(" ").length : 0;
                    if (discordPings) {
                        mentionContent = mentionContent ? `${mentionContent} ${discordPings}` : discordPings;
                    }
                }

                // Registered participants count
                const registeredCount = event.participants.filter(p => p.status === "REGISTERED").length;

                // Create urgency embed for reminder
                const manualMsgKey = `manual-reminder:msg:${eventId}:${Date.now()}`;
                const msgId = await sendChannelMessage(
                    targetChannelId,
                    mentionContent,
                    {
                        embedTitle: `⏰ RAPPEL: ${event.title}`,
                        embedColor: 0xff6b35, // Orange urgence
                        embedFooter: `SigilOS • ${guildConfig.name}${voiceSkipped > 0 ? ` • ${voiceSkipped} déjà en vocal non pingé(s)` : ""}`,
                        fields: [
                            { name: "⏱️ Commence dans", value: `**${timeUntil}**`, inline: true },
                            { name: "📆 Date", value: dateStr, inline: true },
                            { name: "⏰ Horaire", value: timeStr, inline: true },
                            { name: "👥 Inscrits", value: `${registeredCount}${event.maxParticipants ? `/${event.maxParticipants}` : ""} participants`, inline: true },
                            { name: `${typeConfig.emoji} Type`, value: event.type.replace(/_/g, " "), inline: true },
                            { name: "💡 Rappel", value: "Préparez-vous, l'événement arrive bientôt !", inline: false }
                        ],
                        storeMessageIdKey: manualMsgKey,
                        storeMessageIdTTL: 30 * 24 * 3600,
                    }
                );
                discordSent = !!msgId;

                // Store reminder message ID so it can be cleaned up when event is completed/cancelled
                if (msgId) {
                    const existingMeta = (event.metadata as any) || {};
                    const existingReminders = existingMeta.reminderMessages || [];
                    const newReminderMessages = [...existingReminders, { channelId: targetChannelId, messageId: msgId, messageKey: manualMsgKey }];
                    await db.guildEvent.update({
                        where: { id: eventId },
                        data: { metadata: { ...existingMeta, reminderMessages: newReminderMessages } }
                    }).catch(() => {});
                }
            }
        }

        // `lastRemindedAt` met les rappels AUTOMATIQUES en silence 30 min (anti-double
        // ping) : on ne le pose que si quelque chose est réellement parti. Un rappel qui
        // n'a rien pu envoyer ne doit pas bloquer le cron pour rien.
        if (discordSent || sentCount > 0) {
            await db.guildEvent.update({
                where: { id: eventId },
                data: { lastRemindedAt: new Date() }
            });
        }

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true, sentCount, discordSent, pinged: voicePinged, skipped: voiceSkipped };
    } catch (error) {
        logger.error("[Calendar] sendEventReminder Error:", error);
        return { success: false, error: "Erreur lors de l'envoi des rappels" };
    }
}

/**
 * Statut vocal avant rappel manuel : qui est déjà en vocal avec l'organisateur.
 * Lecture seule (aucun ping) — alimente la modale « Rappel Discord ».
 * Visible par : créateur du post OU admin/gestionnaire calendrier (même règle
 * que `sendEventReminder`).
 */
export async function getEventVoiceStatus(guildId: string, eventId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const event = await db.guildEvent.findUnique({
            where: { id: eventId, guildId: guildConfig.id },
            select: {
                id: true,
                creatorId: true,
                participants: {
                    where: { status: { in: ["REGISTERED", "CONFIRMED"] } },
                    select: { userId: true },
                },
            },
        });
        if (!event) return { success: false, error: "Événement introuvable" };
        if (event.creatorId !== ctx.id && !ctx.canManageCalendar) {
            return { success: false, error: "Seul l'organisateur peut voir ce statut" };
        }

        const accounts = await db.account.findMany({
            where: { userId: { in: event.participants.map(p => p.userId) }, provider: "discord" },
            select: { providerAccountId: true },
        });
        const captainAccount = await db.account.findFirst({
            where: { userId: event.creatorId, provider: "discord" },
            select: { providerAccountId: true },
        });
        const { splitByVoice } = await import("@/server/voice-reminder-service");
        const split = await splitByVoice(
            guildId,
            accounts.map(a => a.providerAccountId),
            captainAccount?.providerAccountId ?? null
        );
        return {
            success: true,
            total: accounts.length,
            present: split.presentCount,
            absent: split.absentCount,
            captainInVoice: !!split.captainChannelId,
        };
    } catch (error) {
        logger.error("[Calendar] getEventVoiceStatus Error:", error);
        return { success: false, error: "Erreur lors de la lecture du vocal" };
    }
}

/**
 * Get events that need reminders (for cron job)
 * Returns events where:
 * - status = PUBLISHED
 * - startDate is within notifyBefore minutes
 * - lastRemindedAt is null or was more than notifyBefore ago
 */
export async function getEventsNeedingReminders() {
    try {
        const now = new Date();

        const events = await db.guildEvent.findMany({
            where: {
                status: "PUBLISHED",
                startDate: { gt: now },
                notifyBefore: { not: null }
            },
            include: {
                guild: { select: { discordGuildId: true } },
                participants: {
                    where: { status: { in: ["REGISTERED", "RESERVE"] } },
                    include: { user: { select: { id: true } } }
                }
            }
        });

        // Filter events that need reminder
        const needsReminder = events.filter(event => {
            if (!event.notifyBefore) return false;

            const msUntilEvent = event.startDate.getTime() - now.getTime();
            const notifyAtMs = event.notifyBefore * 60 * 1000;

            // Event is within notify window
            if (msUntilEvent > notifyAtMs) return false;

            // Not already reminded
            if (event.lastRemindedAt) {
                const msSinceReminder = now.getTime() - event.lastRemindedAt.getTime();
                // Don't remind again if already reminded within the window
                if (msSinceReminder < notifyAtMs) return false;
            }

            return true;
        });

        return { success: true, events: needsReminder };
    } catch (error) {
        logger.error("[Calendar] getEventsNeedingReminders Error:", error);
        return { success: false, events: [] };
    }
}

// ============================================
// DISCORD NOTIFICATION
// ============================================

const pingRateLimit = new Map<string, number>();
const PING_COOLDOWN = 5 * 60 * 1000; // 5 minutes

/**
 * Send event to Discord channel as rich embed
 * Rate limited: 1 notification per event per 5 minutes
 * @param pingRoleId - Optional role ID to mention (use "everyone" for @everyone)
 */
export async function sendCalendarDiscordNotification(guildId: string, eventId: string, pingRoleId?: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const event = await db.guildEvent.findUnique({
            where: { id: eventId },
            include: {
                participants: {
                    where: { status: "REGISTERED" }
                }
            }
        });

        if (!event) return { success: false, error: "Événement introuvable" };

        const isRaid = event.type === "RAID_OFFICIAL";

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                id: true,
                calendarNotifyChannelId: true,
                raidNotifyChannelId: true,
                name: true,
                calendarPingRoleIds: true,
                raidPingRoleIds: true,
                raidGigalodonNotifyChannelId: true,
                raidSanctuaireNotifyChannelId: true
            }
        });

        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const meta = event.metadata as any;
        let targetChannelId = guildConfig.calendarNotifyChannelId;
        if (isRaid) {
            if (meta?.raidType === "gigalodon") {
                targetChannelId = guildConfig.raidGigalodonNotifyChannelId || guildConfig.raidNotifyChannelId;
            } else if (meta?.raidType === "jardin") {
                targetChannelId = guildConfig.raidSanctuaireNotifyChannelId || guildConfig.raidNotifyChannelId;
            } else {
                targetChannelId = guildConfig.raidNotifyChannelId;
            }
        }

        const allowedRoleIds: string[] = isRaid
            ? guildConfig.raidPingRoleIds
            : guildConfig.calendarPingRoleIds;

        // SECURITY: Validate pingRoleId against the admin-configured whitelist
        if (pingRoleId && pingRoleId !== "everyone") {
            if (!allowedRoleIds.includes(pingRoleId)) {
                return { success: false, error: "Ce rôle n'est pas autorisé pour les notifications de calendrier" };
            }
        }
        // Block @everyone unless explicitly whitelisted via special sentinel value
        if (pingRoleId === "everyone" && !allowedRoleIds.includes("everyone")) {
            return { success: false, error: "@everyone n'est pas autorisé pour les notifications de calendrier" };
        }
        if (!targetChannelId) {
            return {
                success: false,
                error: isRaid
                    ? "Salon Discord raid non configuré. Allez dans Admin > Raids."
                    : "Salon Discord non configuré. Allez dans Admin > Calendrier."
            };
        }

        // SECURITY: Validate channel belongs to this guild
        const { validateChannelBelongsToGuild } = await import("@/server/discord");
        const isValidChannel = await validateChannelBelongsToGuild(targetChannelId, guildId);
        if (!isValidChannel) {
            return { success: false, error: "Salon Discord invalide ou n'appartient pas à ce serveur" };
        }

        // Permission check: must be creator or admin
        if (event.creatorId !== ctx.id && !ctx.canManageCalendar) {
            return { success: false, error: "Seul l'organisateur peut partager l'événement" };
        }

        // Rate limit check
        const lastPing = pingRateLimit.get(eventId);
        if (lastPing && Date.now() - lastPing < PING_COOLDOWN) {
            const minutesLeft = Math.ceil((PING_COOLDOWN - (Date.now() - lastPing)) / 60000);
            return { success: false, error: `Veuillez attendre ${minutesLeft} minute(s) avant de renvoyer une notification.` };
        }

        // Fixed Timezone Handling via Discord Dynamic Timestamps
        const startTs = Math.floor(new Date(event.startDate).getTime() / 1000);
        const endTs = Math.floor(new Date(event.endDate || event.startDate).getTime() / 1000);
        
        const { getAppBaseUrl } = await import("@/lib/utils");
        const publicUrl = getAppBaseUrl();

        // Build Participant Lists (simplified for repost)
        const registeredCount = event.participants.length;

        // Resolve Type Config
        const typeConfig = { emoji: "📅", color: 0x5865F2 };

        // Resolve Mentions
        // SECURITY: All role IDs — whether from param or metadata — must be in the whitelist
        let mentionContent = "";

        if (pingRoleId) {
            // Already validated above — safe to use directly
            if (pingRoleId === "everyone") mentionContent = "@everyone";
            else mentionContent = `<@&${pingRoleId}>`;
        } else if (meta?.mentionRoleIds && Array.isArray(meta.mentionRoleIds)) {
            // SECURITY: Filter metadata role IDs through whitelist
            const safeIds = (meta.mentionRoleIds as string[]).filter((id) => allowedRoleIds.includes(id));
            mentionContent = safeIds.map((id) => `<@&${id}>`).join(" ");
        } else if (meta?.mentionType === "EVERYONE" && allowedRoleIds.includes("everyone")) {
            // SECURITY: Only allow @everyone if explicitly in whitelist
            mentionContent = "@everyone";
        } else if (meta?.mentionType === "ROLE" && meta?.mentionRoleId && allowedRoleIds.includes(meta.mentionRoleId)) {
            // SECURITY: Validate single stored mentionRoleId against whitelist
            mentionContent = `<@&${meta.mentionRoleId}>`;
        }

        // Raid Specifics
        let embedImage = undefined;
        let embedThumb = undefined;
        const raidTitle = event.title;

        if (event.type === "RAID_OFFICIAL" && meta) {
            if (meta.raidType === "gigalodon") {
                embedImage = "https://images.unsplash.com/photo-1551244072-5d12893278ab?q=80&w=1000&auto=format&fit=crop"; 
                embedThumb = "https://static.ankama.com/dofus/www/game/monsters/200/5129.png";
            } else if (meta.raidType === "jardin") {
                embedImage = "https://images.unsplash.com/photo-1518531933037-91b2f5f229cc?q=80&w=1000&auto=format&fit=crop";
                embedThumb = "https://static.ankama.com/dofus/www/game/monsters/200/5131.png";
            }
        }

        // Send Discord message
        const { sendChannelMessage } = await import("@/server/discord");
        const messageId = await sendChannelMessage(
            targetChannelId,
            mentionContent,
            {
                embedTitle: `${typeConfig.emoji} ${raidTitle}`,
                embedColor: typeConfig.color,
                embedImage,
                embedThumbnail: embedThumb,
                embedFooter: `SigilOS • Calendrier ${guildConfig.name}`,
                fields: [
                    { name: "📅 Date", value: `<t:${startTs}:d> (<t:${startTs}:D>)`, inline: true },
                    { name: "⏰ Horaire", value: `<t:${startTs}:t> - <t:${endTs}:t> (<t:${startTs}:R>)`, inline: true },
                    { name: "👥 Places", value: `${registeredCount}/${event.maxParticipants || "∞"}`, inline: true },
                    { name: "👑 Capitaine", value: meta?.raidCaptain || "À déterminer", inline: true },
                    { name: "🔗 Lien", value: `[Voir sur le Dashboard](${publicUrl}/dashboard/${guildId}/calendar?event=${event.id})`, inline: true },
                    { name: "📝 Description", value: event.description || "*Pas de description*", inline: false },
                ],
                components: [
                    {
                        type: 1,
                        components: [
                            { type: 2, style: 3, label: "S'inscrire", emoji: { name: "✅" }, custom_id: `calendar:join:${event.id}` },
                            { type: 2, style: 4, label: "Se désinscrire", emoji: { name: "🚪" }, custom_id: `calendar:leave:${event.id}` }
                        ]
                    },
                    buildClassSelectRow(`calendar:class:${event.id}`, "Choisir ma classe pour cet événement…"),
                ]
            }
        );

        if (!messageId) {
            return { success: false, error: "Échec de l'envoi. Vérifiez les permissions du bot." };
        }

        // Update rate limit cache
        pingRateLimit.set(eventId, Date.now());

        revalidatePath(`/dashboard/${guildId}/calendar`);
        return { success: true };
    } catch (error) {
        logger.error("[Calendar] sendCalendarDiscordNotification Error:", error);
        return { success: false, error: "Erreur lors de l'envoi" };
    }
}

/**
 * Get Discord roles for calendar notifications
 * Used to populate the role selection dropdown
 */
export async function getDiscordRolesForCalendar(guildId: string, isRaid?: boolean) {
    const ctx = await getUserContext(guildId);
    // Gestionnaire du calendrier : rôles calendrier ; officier de raid seul : rôles raid uniquement.
    if (!ctx.isAuthenticated || (!ctx.canManageCalendar && !(isRaid === true && ctx.canManageRaid))) {
        return { roles: [], everyoneAllowed: false };
    }

    try {
        const config = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { calendarPingRoleIds: true, raidPingRoleIds: true }
        });
        const allowedRoleIds: string[] = isRaid
            ? (config?.raidPingRoleIds ?? [])
            : (config?.calendarPingRoleIds ?? []);
        const everyoneAllowed = allowedRoleIds.includes("everyone");

        const { fetchGuildRoles } = await import("@/server/discord");
        const roles = await fetchGuildRoles(guildId, { excludeManaged: true });

        // Filter by whitelist configuration
        const filtered = roles
            .filter(role => allowedRoleIds.includes(role.id))
            .map(role => ({
                id: role.id,
                name: role.name,
                color: role.color
            }));

        return { roles: filtered, everyoneAllowed };
    } catch (error) {
        logger.error("[Calendar] getDiscordRolesForCalendar Error:", error);
        return { roles: [], everyoneAllowed: false };
    }
}

/**
 * Get public config for calendar (e.g., notify channel id) for UI components
 */
export async function getCalendarPublicConfig(guildId: string) {
    try {
        const ctx = await getUserContext(guildId);
        if (!ctx.isAuthenticated) return { success: false, error: "Non autorisé" };

        const config = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { 
                calendarNotifyChannelId: true, 
                raidNotifyChannelId: true,
                raidGigalodonNotifyChannelId: true,
                raidSanctuaireNotifyChannelId: true,
                raidAllowedSignUpRoleIds: true,
                calendarPingRoleIds: true,
                raidPingRoleIds: true,
            }
        });

        if (!config) return { success: false, error: "Guilde introuvable" };
        
        return { success: true, data: config };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
}

