import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    formatDateTimeFr,
    isSignalAborted,
    matchesSearchText,
    resolveEventPeriodWindow,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const STATUS_LABELS: Record<string, string> = {
    DRAFT: "Brouillon",
    PUBLISHED: "Publié",
    COMPLETED: "Terminé",
    CANCELLED: "Annulé",
};

const TYPE_LABELS: Record<string, string> = {
    RAID_OFFICIAL: "Raid officiel",
    EVENT_GUILD: "Événement de guilde",
    SESSION_MISSIONS: "Session missions",
    SORTIE_FARM: "Sortie farm",
    ALMANAX_BONUS: "Bonus Almanax",
    GUILD_MISSION: "Mission de guilde",
    SONGES_RUN: "Songes infinis",
    DUNGEON_FARM: "Farm donjons",
    SOCIAL: "Social",
    OFFICIAL_RESET: "Reset officiel",
    OTHERS: "Autre",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

/** Lot borné relu sans filtre SQL quand la cible est approximative (« krala » → « Kralamoure »). */
const EVENTS_FUZZY_SCAN = 120;

type EventRow = {
    id: string;
    title: string;
    description: string | null;
    type: string;
    status: string;
    startDate: Date;
    endDate: Date;
    location: string | null;
    maxParticipants: number | null;
    _count: { participants: number };
};

const EVENT_SELECT = {
    id: true,
    title: true,
    description: true,
    type: true,
    status: true,
    startDate: true,
    endDate: true,
    location: true,
    maxParticipants: true,
    _count: { select: { participants: true } },
} as const;

function toCard(row: EventRow, guildId: string): CopilotCard {
    const start = formatDateTimeFr(row.startDate);
    const end = formatDateTimeFr(row.endDate);
    const subtitle = start && end ? `${start} → ${end}` : start || end || undefined;
    const participants =
        row.maxParticipants != null
            ? `${row._count.participants}/${row.maxParticipants}`
            : String(row._count.participants);
    const facts: CopilotFact[] = [
        { label: "Statut", value: STATUS_LABELS[row.status] ?? truncateText(row.status, 30) },
        { label: "Participants", value: participants },
        { label: "Type", value: TYPE_LABELS[row.type] ?? truncateText(row.type, 40) },
    ];
    if (row.location && row.location.trim()) {
        facts.push({ label: "Lieu", value: truncateText(row.location, 80) });
    }
    const description = row.description ? truncateText(row.description, 300) : "";
    return {
        id: `events:${row.id}`,
        kind: "event",
        domain: "events",
        title: truncateText(row.title, 160) || "Événement",
        subtitle: subtitle || (description || undefined),
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/calendar`,
    };
}

export const eventsTool: CopilotTool = {
    id: "events",
    label: "Calendrier",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewCalendar === true;
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const filters = input.intent.filters;
        const target = (filters.target ?? "").trim();

        const window = resolveEventPeriodWindow(filters.period, filters.dateFrom, filters.dateTo, new Date());

        const startDate: Prisma.DateTimeFilter = {};
        if (window.startGte) startDate.gte = window.startGte;
        if (window.startLte) startDate.lte = window.startLte;
        const endDate: Prisma.DateTimeFilter = {};
        if (window.endGte) endDate.gte = window.endGte;
        if (window.endLte) endDate.lte = window.endLte;

        const baseWhere: Prisma.GuildEventWhereInput = {
            guild: { discordGuildId: guildId },
            ...(Object.keys(startDate).length > 0 ? { startDate } : {}),
            ...(Object.keys(endDate).length > 0 ? { endDate } : {}),
            // Un membre non gestionnaire ne voit que les événements publiés ou terminés.
            ...(input.scope.ctx.canManageCalendar
                ? {}
                : { status: { in: ["PUBLISHED", "COMPLETED"] } }),
        };
        const where: Prisma.GuildEventWhereInput = target
            ? {
                  ...baseWhere,
                  OR: [
                      { title: { contains: target, mode: "insensitive" } },
                      { description: { contains: target, mode: "insensitive" } },
                  ],
              }
            : baseWhere;

        const rows: EventRow[] = await db.guildEvent.findMany({
            where,
            select: EVENT_SELECT,
            orderBy: { startDate: window.order },
            take: limit,
        });

        // Repli borné : dès que la recherche SQL par sous-chaîne ne remplit pas
        // la page, on relit la fenêtre (plafonnée) et on applique la tolérance
        // accents/pluriels/préfixes/fautes simples (« krala » → « Kralamoure »).
        let candidates: EventRow[] = rows;
        if (target && rows.length < limit && !isSignalAborted(input.signal)) {
            const fallback: EventRow[] = await db.guildEvent.findMany({
                where: baseWhere,
                select: EVENT_SELECT,
                orderBy: { startDate: window.order },
                take: EVENTS_FUZZY_SCAN,
            });
            const seen = new Set(rows.map((row) => row.id));
            candidates = [...rows];
            for (const row of fallback) {
                if (seen.has(row.id)) continue;
                seen.add(row.id);
                candidates.push(row);
            }
        }

        const filtered = candidates
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                if (target && !matchesSearchText(target, [row.title, row.description ?? ""])) return false;
                return true;
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            const periodLabel =
                filters.period === "past"
                    ? "sur la période passée"
                    : target
                      ? `pour « ${truncateText(target, 60)} »`
                      : "sur cette période";
            return {
                cards: [],
                answer: `Aucun événement ${periodLabel}.`,
                suggestions: [],
            };
        }

        const cards = filtered.map((row) => toCard(row, guildId));
        const past = filters.period === "past";
        return {
            answer: `${cards.length} événement${cards.length > 1 ? "s" : ""} ${past ? "passé" : "à venir"}${cards.length > 1 ? "s" : ""}.`,
            cards,
            suggestions: [],
        };
    },
};
