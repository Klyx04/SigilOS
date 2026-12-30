import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    formatDateFr,
    isSignalAborted,
    matchesSearchText,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const CATEGORY_LABELS: Record<string, string> = {
    SUGGESTION: "Suggestion",
    AMELIORATION: "Amélioration",
    EVENT: "Événement",
    MISSION: "Mission",
    AUTRE: "Autre",
};

const STATUS_LABELS: Record<string, string> = {
    DRAFT: "Brouillon",
    ACTIVE: "En cours",
    CLOSED: "Clôturé",
    CANCELLED: "Annulé",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type PollRow = {
    id: string;
    title: string;
    description: string | null;
    category: string;
    status: string;
    expiresAt: Date | null;
    isScheduled: boolean;
    _count: { options: number };
};

const POLL_SELECT = {
    id: true,
    title: true,
    description: true,
    category: true,
    status: true,
    expiresAt: true,
    isScheduled: true,
    _count: { select: { options: true } },
} as const;

function toCard(row: PollRow, guildId: string): CopilotCard {
    const facts: CopilotFact[] = [
        { label: "Catégorie", value: CATEGORY_LABELS[row.category] ?? truncateText(row.category, 40) },
        { label: "Statut", value: STATUS_LABELS[row.status] ?? truncateText(row.status, 30) },
        { label: "Options", value: String(row._count.options) },
    ];
    if (row.expiresAt) {
        facts.push({ label: "Clôture", value: formatDateFr(row.expiresAt) });
    }
    return {
        id: `polls:${row.id}`,
        kind: "poll",
        domain: "polls",
        title: truncateText(row.title, 160) || "Sondage",
        ...(row.description ? { subtitle: truncateText(row.description, 300) } : {}),
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/sondages`,
    };
}

export const pollsTool: CopilotTool = {
    id: "polls",
    label: "Sondages",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewPolls === true;
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const target = (input.intent.filters.target ?? "").trim();

        const where: Prisma.PollWhereInput = {
            guild: { discordGuildId: guildId },
            status: "ACTIVE",
            ...(target
                ? {
                      OR: [
                          { title: { contains: target, mode: "insensitive" } },
                          { description: { contains: target, mode: "insensitive" } },
                      ],
                  }
                : {}),
        };

        const rows: PollRow[] = await db.poll.findMany({
            where,
            select: POLL_SELECT,
            orderBy: { createdAt: "desc" },
            take: limit,
        });

        const filtered = rows
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                return !target || matchesSearchText(target, [row.title, row.description ?? ""]);
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucun sondage en cours ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucun sondage en cours dans la guilde.",
                suggestions: [],
            };
        }

        const cards = filtered.map((row) => toCard(row, guildId));
        return {
            cards,
            answer: `${cards.length} sondage${cards.length > 1 ? "s" : ""} en cours.`,
            suggestions: [],
        };
    },
};
