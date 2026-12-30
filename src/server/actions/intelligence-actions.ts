import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { getMyOcreProgress, OcreProgressData } from "./ocre-actions";
import { UserContext } from "./user-actions";

export type FocusCardType = "OCRE_STEP" | "SONGES_RECRUIT" | "MISSION_URGENT" | "WELCOME";

export interface FocusCardData {
    type: FocusCardType;
    title: string;
    description: string;
    actionLabel: string;
    actionHref: string;
    priority: number; // 0-100
    asset?: string;
    metadata?: any;
}

/**
 * The Brain of SigilOS Dashboard.
 * Analyzes user state and returns the most relevant "Focus" action.
 */
/** Événement déjà lu par `getDashboardCalendar` — évite une seconde requête `GuildEvent`. */
type DashboardFocusEvent = {
    id: string;
    title: string;
    type: string;
    startDate: Date;
    endDate: Date;
};

export async function getDashboardFocus(
    guildId: string, 
    user: UserContext,
    prefetchedOcre?: OcreProgressData | null,
    prefetchedEvent?: DashboardFocusEvent | null,
): Promise<FocusCardData> {
    const cards: FocusCardData[] = [];

    try {
        // 1. Check Ocre Progress (Use prefetched data if available to save DB connections)
        // `null` = déjà tenté par l'appelant et indisponible : on ne relance pas
        // l'action (qui consomme un rate-limit) ; `undefined` = non préchargé.
        if (user.canViewProfile && prefetchedOcre !== null) {
            let ocreData = prefetchedOcre;
            
            if (!ocreData) {
                const ocre = await getMyOcreProgress(guildId);
                if (ocre.success) ocreData = ocre.data;
            }

            if (ocreData) {
                const stats = ocreData.stats;
                if (stats.progressPercent > 80 && stats.progressPercent < 100) {
                    cards.push({
                        type: "OCRE_STEP",
                        title: "Quête Ocre : Prochaine étape",
                        description: `Vous avez complété ${stats.progressPercent}% de la quête. Plus que ${stats.manquants} monstres pour valider l'étape.`,
                        actionLabel: "Voir les monstres",
                        actionHref: `/dashboard/${guildId}/profile?tab=ocre`,
                        priority: stats.progressPercent,
                        asset: "/assets/dofus/modules/dofus_ocre.png"
                    });
                }
            }
        }

        // 2. Check Songes Runs in recruitment — requête légère : seuls l'id, la
        // difficulté et le nombre de membres sont nécessaires pour compter les
        // places libres (pas les membres, la waitlist, les demandes ni les étages).
        if (user.canViewSonges) {
            const recruitingRuns = await db.dreamRun.findMany({
                where: { guildId, status: "RECRUITING" },
                select: {
                    id: true,
                    difficulty: true,
                    _count: { select: { members: true } },
                },
                orderBy: { createdAt: "desc" },
                take: 50,
            });
            const openRuns = recruitingRuns.filter((run) => run._count.members < 4);

            if (openRuns.length === 1) {
                const run = openRuns[0];
                const missing = 4 - run._count.members;
                cards.push({
                    type: "SONGES_RECRUIT",
                    title: "Recrutement Songes",
                    description: `Un groupe pour une run ${run.difficulty} cherche ${missing} ${missing > 1 ? 'joueurs' : 'joueur'}.`,
                    actionLabel: "Consulter la run",
                    actionHref: `/dashboard/${guildId}/songes`,
                    priority: 85,
                    asset: "/assets/dofus/modules/songes_run.png"
                });
            } else if (openRuns.length > 1) {
                const totalMissing = openRuns.reduce((acc, run) => acc + (4 - run._count.members), 0);
                cards.push({
                    type: "SONGES_RECRUIT",
                    title: "Recrutements Songes",
                    description: `${openRuns.length} groupes de runs cherchent actuellement un total de ${totalMissing} joueurs.`,
                    actionLabel: "Voir les runs",
                    actionHref: `/dashboard/${guildId}/songes`,
                    priority: 88,
                    asset: "/assets/dofus/modules/songes_run.png"
                });
            }
        }

        // 3. Check for Active / Upcoming Official Raids or Guild Events
        if (user.canViewCalendar) {
            const now = new Date();
            const upcomingEvents = prefetchedEvent !== undefined
                ? (prefetchedEvent ? [prefetchedEvent] : [])
                : await db.guildEvent.findMany({
                    where: {
                        guild: { discordGuildId: guildId },
                        startDate: { lte: new Date(now.getTime() + 24 * 60 * 60 * 1000) }, // In next 24 hours
                        endDate: { gte: now }, // Not ended yet
                        status: "PUBLISHED",
                        type: { in: ["RAID_OFFICIAL", "EVENT_GUILD"] }
                    },
                    orderBy: { startDate: "asc" },
                    take: 1
                });

            if (upcomingEvents.length > 0) {
                const event = upcomingEvents[0];
                const isRaid = event.type === "RAID_OFFICIAL";
                // Use relative time (locale-independent) — never format absolute dates server-side
                const { formatDistanceToNow } = await import("date-fns");
                const { fr } = await import("date-fns/locale");
                const rel = formatDistanceToNow(new Date(event.startDate), { locale: fr, addSuffix: false });
                cards.push({
                    type: isRaid ? "SONGES_RECRUIT" : "WELCOME", // Reuses styling indicators
                    title: isRaid ? "🔥 RAID EN COURS / IMMINENT" : "🎉 ÉVÉNEMENT MAJEUR",
                    description: `Rejoignez "${event.title}" prévu dans ${rel} .`,
                    actionLabel: "S'inscrire / Rejoindre",
                    actionHref: `/dashboard/${guildId}/calendar?event=${event.id}`,
                    priority: 95, // Highest priority to put it at the very top of the Dashboard Focus Hero
                    asset: isRaid ? "/assets/dofus/modules/calendar.png" : "/assets/dofus/modules/party.png"
                });
            }
        }

        // 4. Fallback: Welcome / Activities
        if (user.canViewMissions) {
            cards.push({
                type: "WELCOME",
                title: "Objectifs de Guilde",
                description: "Consultez les missions disponibles pour cette semaine et participez à l'effort collectif.",
                actionLabel: "Voir les missions",
                actionHref: `/dashboard/${guildId}/missions`,
                priority: 10,
                asset: "/assets/dofus/modules/guildatons.png"
            });
        } else {
            // General fallback if missions are restricted
            cards.push({
                type: "WELCOME",
                title: "Découvrez SigilOS",
                description: "Consultez la présentation de la guilde et la documentation pour bien commencer.",
                actionLabel: "Lire le guide",
                actionHref: `/dashboard/${guildId}/presentation`,
                priority: 10,
                asset: "/assets/dofus/modules/guild.png"
            });
        }

    } catch (e) {
        logger.error("[Intelligence] Focus generation failed:", e);
    }

    // Return highest priority card
    return cards.sort((a, b) => b.priority - a.priority)[0];
}
