import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import { clampToolLimit, formatDateFr, isSignalAborted, matchesSearchText, truncateText } from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const TRACKER_STATUS_LABELS: Record<string, string> = {
    A_FAIRE: "À faire",
    A_INVESTIGUER: "À investiguer",
    EN_COURS: "En cours",
    TERMINE: "Terminé",
    IGNORE: "Ignoré",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type TrackerRow = {
    id: string;
    publicRef: string | null;
    category: string;
    trackerStatus: string | null;
    description: string;
    createdAt: Date;
};

const TRACKER_SELECT = {
    id: true,
    publicRef: true,
    category: true,
    trackerStatus: true,
    description: true,
    createdAt: true,
} as const;

function toCard(row: TrackerRow, guildId: string): CopilotCard {
    const ref = truncateText(row.publicRef || "Signalement", 40);
    const facts: CopilotFact[] = [
        {
            label: "Statut",
            value: TRACKER_STATUS_LABELS[row.trackerStatus ?? ""] ?? "Non défini",
        },
        { label: "Catégorie", value: truncateText(row.category, 40) || "Autre" },
        { label: "Créé le", value: formatDateFr(row.createdAt) || "—" },
    ];
    const href = row.publicRef
        ? `/dashboard/${guildId}/tracker?bug=${encodeURIComponent(row.publicRef)}`
        : `/dashboard/${guildId}/tracker`;
    return {
        id: `tracker:${row.id}`,
        kind: "tracker",
        domain: "tracker",
        title: ref,
        ...(row.description ? { subtitle: truncateText(row.description, 300) } : {}),
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href,
    };
}

export const trackerTool: CopilotTool = {
    id: "tracker",
    label: "Tracker de signalements",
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

        // Pas de modèle `Tracker` dédié : le module lit `SupportTicket` (origin FEEDBACK,
        // `guildId` = GuildConfig.id). On résout donc l'id interne de la guilde du scope.
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig || isSignalAborted(input.signal)) return EMPTY_OUTPUT;

        // Toujours exiger une référence publique : un ticket sans `publicRef`
        // (création interrompue, legacy) reste hors du tracker membre même si sa
        // description correspond à la recherche.
        const where: Prisma.SupportTicketWhereInput = {
            guildId: guildConfig.id,
            origin: "FEEDBACK",
            publicRef: { not: null },
            ...(target
                ? {
                      OR: [
                          { publicRef: { contains: target, mode: "insensitive" } },
                          { description: { contains: target, mode: "insensitive" } },
                      ],
                  }
                : {}),
        };

        const rows: TrackerRow[] = await db.supportTicket.findMany({
            where,
            select: TRACKER_SELECT,
            orderBy: { createdAt: "desc" },
            take: limit,
        });

        const filtered = rows
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                if (!target) return true;
                return matchesSearchText(target, [row.publicRef ?? "", row.description, row.category]);
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucun signalement ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucun signalement public dans le tracker de la guilde.",
                suggestions: [],
            };
        }

        const cards = filtered.map((row) => toCard(row, guildId));
        return {
            cards,
            answer: `${cards.length} signalement${cards.length > 1 ? "s" : ""} dans le tracker.`,
            suggestions: [],
        };
    },
};
