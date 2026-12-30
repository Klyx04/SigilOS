import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    flattenJsonText,
    isSignalAborted,
    matchesSearchText,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const CATEGORY_LABELS: Record<string, string> = {
    PASSAGE_DONJON: "Donjon",
    FORGEMAGIE: "Forgemagie",
    METIER: "Métier",
    PACK: "Pack",
    COMBAT_QUETE: "Combat de quête",
    QUETE: "Combat de quête / Dofus",
    OCRE: "Quête Ocre",
    TUTORAT: "Tutorat",
    AUTRE: "Autre",
};

const STATUS_LABELS: Record<string, string> = {
    ACTIVE: "Active",
    PAUSED: "En pause",
    CLOSED: "Clôturée",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type ServiceRow = {
    id: string;
    title: string;
    description: string | null;
    category: string;
    status: string;
    price: string | null;
    dofusItemName: string | null;
    questName: string | null;
    dungeonName: string | null;
    professions: unknown;
    profile: { id: string; pseudoDofus: string | null; discordNickname: string | null };
};

const SERVICE_SELECT = {
    id: true,
    title: true,
    description: true,
    category: true,
    status: true,
    price: true,
    dofusItemName: true,
    questName: true,
    dungeonName: true,
    professions: true,
    profile: {
        select: {
            id: true,
            pseudoDofus: true,
            discordNickname: true,
        },
    },
} as const;

const AUTHORIZED = (ctx: Parameters<CopilotTool["canRun"]>[0]) =>
    ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewServices === true;

function buildTextQuery(target: string) {
    const mode = "insensitive" as const;
    return [
        { title: { contains: target, mode } },
        { description: { contains: target, mode } },
        { dofusItemName: { contains: target, mode } },
        { questName: { contains: target, mode } },
        { dungeonName: { contains: target, mode } },
    ];
}

function rowSearchFields(row: ServiceRow): string[] {
    return [
        row.title,
        row.description ?? "",
        row.dofusItemName ?? "",
        row.questName ?? "",
        row.dungeonName ?? "",
        flattenJsonText(row.professions),
    ];
}

function toCard(row: ServiceRow, guildId: string): CopilotCard {
    const artisan = truncateText(row.profile.pseudoDofus || row.profile.discordNickname || "Membre", 60);
    const facts: CopilotFact[] = [
        { label: "Artisan", value: artisan },
        { label: "Catégorie", value: CATEGORY_LABELS[row.category] ?? truncateText(row.category, 40) },
    ];
    if (row.price && row.price.trim()) {
        facts.push({ label: "Prix", value: truncateText(row.price, 60) });
    }
    facts.push({ label: "Statut", value: STATUS_LABELS[row.status] ?? truncateText(row.status, 30) });

    const subtitle = row.description ? truncateText(row.description, 300) : undefined;
    return {
        id: `services:${row.id}`,
        kind: "service",
        domain: "services",
        title: truncateText(row.title, 160) || "Service",
        ...(subtitle ? { subtitle } : {}),
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/services`,
    };
}

export const servicesTool: CopilotTool = {
    id: "services",
    label: "Services & artisans",
    canRun(ctx) {
        try {
            return AUTHORIZED(ctx);
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const target = (input.intent.filters.target ?? "").trim();
        const author = (input.intent.filters.author ?? "").trim();
        const guildId = input.scope.guildId;

        const baseWhere = {
            guild: { discordGuildId: guildId },
            status: "ACTIVE" as const,
        };

        const rows: ServiceRow[] = await db.serviceListing.findMany({
            where: target ? { ...baseWhere, OR: buildTextQuery(target) } : baseWhere,
            select: SERVICE_SELECT,
            orderBy: { updatedAt: "desc" },
            take: limit,
        });

        if (target && rows.length < limit && !isSignalAborted(input.signal)) {
            // Repli borné sans filtre texte : rattrape accents et fautes de frappe simples.
            const fallback: ServiceRow[] = await db.serviceListing.findMany({
                where: baseWhere,
                select: SERVICE_SELECT,
                orderBy: { updatedAt: "desc" },
                take: limit,
            });
            const seen = new Set(rows.map((row) => row.id));
            for (const row of fallback) {
                if (!seen.has(row.id)) {
                    rows.push(row);
                    seen.add(row.id);
                }
            }
        }

        const filtered = rows
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                if (
                    author &&
                    !matchesSearchText(author, [row.profile.pseudoDofus, row.profile.discordNickname])
                ) {
                    return false;
                }
                if (target && !matchesSearchText(target, rowSearchFields(row))) return false;
                return true;
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucune annonce active ne correspond à « ${truncateText(target, 60)} » dans les services de la guilde.`
                    : "Aucune annonce de service active pour le moment.",
                suggestions: target ? ["Voir tous les services actifs", "Chercher un artisan par métier"] : [],
            };
        }

        const cards = filtered.map((row) => toCard(row, guildId));
        const label = target ? ` pour « ${truncateText(target, 60)} »` : "";
        return {
            answer: `${cards.length} annonce${cards.length > 1 ? "s" : ""} active${cards.length > 1 ? "s" : ""}${label}.`,
            cards,
            suggestions: cards.length === 1 ? ["Voir tous les services actifs"] : [],
        };
    },
};
