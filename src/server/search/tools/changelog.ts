import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import { clampToolLimit, formatDateFr, isSignalAborted, matchesSearchText, truncateText } from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const CATEGORY_LABELS: Record<string, string> = {
    FEATURE: "Nouveauté",
    BUGFIX: "Correction",
    SECURITY: "Sécurité",
    PERFORMANCE: "Performance",
    DOCUMENTATION: "Documentation",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type ChangelogRow = {
    id: string;
    version: string;
    title: string;
    summary: string | null;
    category: string;
    publishedAt: Date;
};

const CHANGELOG_SELECT = {
    id: true,
    version: true,
    title: true,
    summary: true,
    category: true,
    publishedAt: true,
} as const;

function toCard(row: ChangelogRow, guildId: string): CopilotCard {
    const facts: CopilotFact[] = [
        { label: "Version", value: truncateText(row.version, 40) || "—" },
        { label: "Catégorie", value: CATEGORY_LABELS[row.category] ?? truncateText(row.category, 40) },
        { label: "Publié le", value: formatDateFr(row.publishedAt) || "—" },
    ];
    return {
        id: `changelog:${row.id}`,
        kind: "changelog",
        domain: "changelog",
        title: truncateText(row.title, 160) || "Nouveauté",
        ...(row.summary ? { subtitle: truncateText(row.summary, 300) } : {}),
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/changelog`,
    };
}

export const changelogTool: CopilotTool = {
    id: "changelog",
    label: "Mises à jour",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true;
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const target = (input.intent.filters.target ?? "").trim();

        const where: Prisma.ChangelogEntryWhereInput = {
            isInternal: false,
            ...(target
                ? {
                      OR: [
                          { title: { contains: target, mode: "insensitive" } },
                          { summary: { contains: target, mode: "insensitive" } },
                          { version: { contains: target, mode: "insensitive" } },
                      ],
                  }
                : {}),
        };

        const rows: ChangelogRow[] = await db.changelogEntry.findMany({
            where,
            select: CHANGELOG_SELECT,
            orderBy: { publishedAt: "desc" },
            take: limit,
        });

        const filtered = rows
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                if (!target) return true;
                // `matchesSearchText` protège aussi contre les fautes simples, mais le contenu
                // complet n'est pas sélectionné : on se limite au titre, résumé et version.
                return matchesSearchText(target, [row.title, row.summary ?? "", row.version]);
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucune mise à jour ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucune mise à jour publiée pour le moment.",
                suggestions: [],
            };
        }

        const cards = filtered.map((row) => toCard(row, guildId));
        return {
            cards,
            answer: `${cards.length} mise${cards.length > 1 ? "s" : ""} à jour récente${cards.length > 1 ? "s" : ""}.`,
            suggestions: [],
        };
    },
};
