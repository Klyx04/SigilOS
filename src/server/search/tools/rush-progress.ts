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

const RUSH_GUIDE_SLUG = "rush-sylvestre";
const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type GuideProfile = { id: string; pseudoDofus: string | null; discordNickname: string | null };

type GuideProgressRow = {
    id: string;
    isCompleted: boolean;
    completedAt: Date | null;
    characterSlot: string;
    currentStep: string | null;
    completedSteps: unknown;
    profile: GuideProfile;
    milestone: {
        id: string;
        title: string;
        chapterLabel: string;
        chapter: number;
        order: number;
    };
};

const PROGRESS_SELECT = {
    id: true,
    isCompleted: true,
    completedAt: true,
    characterSlot: true,
    currentStep: true,
    completedSteps: true,
    profile: {
        select: { id: true, pseudoDofus: true, discordNickname: true },
    },
    milestone: {
        select: {
            id: true,
            title: true,
            chapterLabel: true,
            chapter: true,
            order: true,
        },
    },
} as const;

function memberName(profile: GuideProfile): string {
    return truncateText(profile.pseudoDofus || profile.discordNickname || "Membre", 60);
}

function stepsCount(value: unknown): number {
    if (Array.isArray(value)) return value.length;
    if (typeof value === "object" && value !== null) return Object.keys(value).length;
    return 0;
}

function toMemberCard(
    profile: GuideProfile,
    rows: GuideProgressRow[],
    totalMilestones: number,
    guildId: string,
): CopilotCard {
    const sorted = [...rows].sort((a, b) => a.milestone.order - b.milestone.order || a.milestone.chapter - b.milestone.chapter);
    const completedRows = sorted.filter((row) => row.isCompleted);
    const current = sorted.find((row) => !row.isCompleted) ?? sorted[sorted.length - 1];
    const currentMilestone = current?.milestone;
    const completedSteps = sorted.reduce((acc, row) => acc + stepsCount(row.completedSteps), 0);
    const total = totalMilestones > 0 ? totalMilestones : sorted.length;
    const progression = total > 0 ? `${completedRows.length}/${total} bloc${total > 1 ? "s" : ""}` : "0 bloc";

    let stateLabel = "Non commencé";
    if (current?.isCompleted) {
        stateLabel = current.completedAt ? `Terminé le ${formatDateFr(current.completedAt)}` : "Terminé";
    } else if (current) {
        stateLabel = current.currentStep
            ? `En cours (${truncateText(current.currentStep, 40)})`
            : "En cours";
    }

    const facts: CopilotFact[] = [
        { label: "Membre", value: memberName(profile) },
        {
            label: "Bloc courant",
            value: currentMilestone
                ? truncateText(
                      currentMilestone.chapterLabel
                          ? `${currentMilestone.chapterLabel} — ${currentMilestone.title}`
                          : currentMilestone.title,
                      120,
                  )
                : "Aucun",
        },
        { label: "État", value: stateLabel },
        {
            label: "Progression",
            value: completedSteps > 0 ? `${progression} · ${completedSteps} étape${completedSteps > 1 ? "s" : ""}` : progression,
        },
    ];

    return {
        id: `rushProgress:${profile.id}`,
        kind: "member",
        domain: "rushProgress",
        title: memberName(profile),
        subtitle: "Rush Sylvestre",
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/quetes-dofus/guide/${RUSH_GUIDE_SLUG}`,
    };
}

export const rushProgressTool: CopilotTool = {
    id: "rushProgress",
    label: "Rush Sylvestre",
    canRun(ctx) {
        try {
            return (
                ctx?.isAuthenticated === true &&
                ctx?.isMember === true &&
                (ctx?.canViewQuests === true || ctx?.canViewRoster === true)
            );
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const author = (input.intent.filters.author ?? "").trim();
        const target = (input.intent.filters.target ?? "").trim();
        const memberQuery = author || target;

        const profileWhere: Prisma.UserProfileWhereInput = {
            guild: { discordGuildId: guildId },
            status: "ACTIVE",
            ...(memberQuery
                ? {
                      OR: [
                          { pseudoDofus: { contains: memberQuery, mode: "insensitive" } },
                          { discordNickname: { contains: memberQuery, mode: "insensitive" } },
                      ],
                  }
                : {}),
        };

        const baseWhere: Prisma.PlayerGuideProgressWhereInput = {
            profile: profileWhere,
            milestone: { guide: { slug: RUSH_GUIDE_SLUG } },
        };

        let rows: GuideProgressRow[] = await db.playerGuideProgress.findMany({
            where: baseWhere,
            select: PROGRESS_SELECT,
            orderBy: { updatedAt: "desc" },
            take: limit,
        });

        if (rows.length === 0 && memberQuery && !isSignalAborted(input.signal)) {
            const fallback: GuideProgressRow[] = await db.playerGuideProgress.findMany({
                where: {
                    profile: { guild: { discordGuildId: guildId }, status: "ACTIVE" },
                    milestone: { guide: { slug: RUSH_GUIDE_SLUG } },
                },
                select: PROGRESS_SELECT,
                orderBy: { updatedAt: "desc" },
                take: limit,
            });
            rows = fallback;
        }

        const filtered = rows
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                if (
                    memberQuery &&
                    !matchesSearchText(memberQuery, [row.profile.pseudoDofus, row.profile.discordNickname])
                ) {
                    return false;
                }
                return true;
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: memberQuery
                    ? `Aucune progression Rush Sylvestre trouvée pour « ${truncateText(memberQuery, 60)} ».`
                    : "Aucune progression Rush Sylvestre enregistrée dans la guilde.",
                suggestions: memberQuery ? ["Voir le guide Rush Sylvestre"] : [],
            };
        }

        const totalMilestonesRaw = await db.guideMilestone.count({
            where: { guide: { slug: RUSH_GUIDE_SLUG } },
        });
        const totalMilestones = Number.isFinite(totalMilestonesRaw) ? totalMilestonesRaw : 0;

        const groups = new Map<string, { profile: GuideProfile; rows: GuideProgressRow[] }>();
        for (const row of filtered) {
            const existing = groups.get(row.profile.id);
            if (existing) existing.rows.push(row);
            else groups.set(row.profile.id, { profile: row.profile, rows: [row] });
        }

        const cards = Array.from(groups.values())
            .slice(0, limit)
            .map((group) => toMemberCard(group.profile, group.rows, totalMilestones, guildId));

        return {
            cards,
            answer:
                cards.length === 1
                    ? `Progression Rush Sylvestre de ${cards[0].title}.`
                    : `${cards.length} membre${cards.length > 1 ? "s" : ""} suivent le Rush Sylvestre.`,
            suggestions: [],
        };
    },
};
