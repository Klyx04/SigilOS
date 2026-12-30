import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { getDofusWeek } from "@/lib/date-utils";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    isSignalAborted,
    normalizeForSearch,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const CATEGORY_LABELS = {
    DONJON: "Donjon",
    REGULATION: "Régulation",
    ANOMALIE: "Anomalie",
    SONGES: "Songes infinis",
    EXPEDITION: "Expédition",
    EVENT: "Événement",
} as const;

type MissionCategoryValue = keyof typeof CATEGORY_LABELS;

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type MissionRow = {
    id: string;
    title: string | null;
    category: string;
    status: string;
    tier: number;
    xpReward: number | null;
    guildatonsReward: number | null;
    weekNumber: number;
    year: number;
    slotIndex: number;
    _count: { submissions: number; interests: number };
};

const MISSION_SELECT = {
    id: true,
    title: true,
    category: true,
    status: true,
    tier: true,
    xpReward: true,
    guildatonsReward: true,
    weekNumber: true,
    year: true,
    slotIndex: true,
    _count: { select: { submissions: true, interests: true } },
} as const;

function rewardLabel(row: MissionRow): string {
    const parts: string[] = [];
    if (row.xpReward != null && row.xpReward > 0) parts.push(`${row.xpReward} XP`);
    if (row.guildatonsReward != null && row.guildatonsReward > 0) {
        parts.push(`${row.guildatonsReward} guildaton${row.guildatonsReward > 1 ? "s" : ""}`);
    }
    return parts.length > 0 ? parts.join(" · ") : "Non précisée";
}

function toCard(row: MissionRow, guildId: string): CopilotCard {
    const categoryLabel = CATEGORY_LABELS[row.category as MissionCategoryValue] ?? truncateText(row.category, 40);
    const title = truncateText(row.title, 160) || `Mission ${categoryLabel}`;
    const facts: CopilotFact[] = [
        { label: "Catégorie", value: categoryLabel },
        { label: "Tier", value: String(row.tier) },
        { label: "Récompense", value: truncateText(rewardLabel(row), 120) },
        {
            label: "Participation",
            value: `${row._count.submissions} soumission${row._count.submissions > 1 ? "s" : ""} · ${row._count.interests} intérêt${row._count.interests > 1 ? "s" : ""}`,
        },
    ];
    return {
        id: `missions:${row.id}`,
        kind: "mission",
        domain: "missions",
        title,
        subtitle: `Semaine ${row.weekNumber} ${row.year}`,
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/missions`,
    };
}

function matchedCategories(target: string): MissionCategoryValue[] {
    const normalized = normalizeForSearch(target);
    if (!normalized) return [];
    const matched: MissionCategoryValue[] = [];
    for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
        const normalizedKey = normalizeForSearch(key);
        const normalizedLabel = normalizeForSearch(label);
        if (
            normalizedKey.includes(normalized) ||
            normalizedLabel.includes(normalized) ||
            normalized.includes(normalizedKey) ||
            normalized.includes(normalizedLabel)
        ) {
            matched.push(key as MissionCategoryValue);
        }
    }
    return matched;
}

export const missionsTool: CopilotTool = {
    id: "missions",
    label: "Missions",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewMissions === true;
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const target = (input.intent.filters.target ?? "").trim();
        const { week, year } = getDofusWeek(new Date());
        const categories = target ? matchedCategories(target) : [];

        const where: Prisma.MissionWhereInput = {
            guild: { discordGuildId: guildId },
            status: "ACTIVE",
            ...(target
                ? {
                      OR: [
                          ...(categories.length > 0
                              ? [{ category: { in: categories } }]
                              : []),
                          { title: { contains: target, mode: "insensitive" } },
                      ],
                  }
                : { weekNumber: week, year }),
        };

        const rows: MissionRow[] = await db.mission.findMany({
            where,
            select: MISSION_SELECT,
            orderBy: target ? { createdAt: "desc" } : [{ tier: "desc" }, { slotIndex: "asc" }],
            take: limit,
        });

        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const filtered = rows.slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucune mission active ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucune mission active pour la semaine en cours.",
                suggestions: target ? ["Voir la mission de la semaine"] : [],
            };
        }

        const cards = filtered.map((row) => toCard(row, guildId));
        const label = target
            ? ` correspondant à « ${truncateText(target, 60)} »`
            : ` pour la semaine ${week} ${year}`;
        return {
            answer: `${cards.length} mission${cards.length > 1 ? "s" : ""} active${cards.length > 1 ? "s" : ""}${label}.`,
            cards,
            suggestions: [],
        };
    },
};
