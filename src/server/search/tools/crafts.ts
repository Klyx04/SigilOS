import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import {
    clampToolLimit,
    flattenJsonText,
    isSignalAborted,
    matchesSearchText,
    normalizeForSearch,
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

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type CrafterRow = { id: string; pseudoDofus: string | null; discordNickname: string | null };

type LegendaryRow = {
    id: string;
    name: string;
    jobRequired: string;
    category: string;
    level: number;
    crafters: CrafterRow[];
};

type CraftServiceRow = {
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

const LEGENDARY_SELECT = {
    id: true,
    name: true,
    jobRequired: true,
    category: true,
    level: true,
    crafters: {
        where: {
            status: "ACTIVE" as const,
        },
        select: {
            id: true,
            pseudoDofus: true,
            discordNickname: true,
        },
    },
} as const;

const CRAFT_SERVICE_SELECT = {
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

function crafterLabel(crafter: CrafterRow): string {
    return truncateText(crafter.pseudoDofus || crafter.discordNickname || "Membre", 60);
}

export const craftsTool: CopilotTool = {
    id: "crafts",
    label: "Artisanat légendaire",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewServices === true;
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const target = (input.intent.filters.target ?? "").trim();

        const scopedCrafters = {
            where: {
                guild: { discordGuildId: guildId },
                status: "ACTIVE" as const,
            },
            select: {
                id: true,
                pseudoDofus: true,
                discordNickname: true,
            },
            take: limit,
        };

        const baseWhere = {
            crafters: {
                some: {
                    guild: { discordGuildId: guildId },
                    status: "ACTIVE" as const,
                },
            },
        };

        let legendaryRows: LegendaryRow[] = await db.legendaryItem.findMany({
            where: target
                ? {
                      AND: [
                          { name: { contains: target, mode: "insensitive" } },
                          baseWhere,
                      ],
                  }
                : baseWhere,
            select: {
                ...LEGENDARY_SELECT,
                crafters: scopedCrafters,
            },
            orderBy: { name: "asc" },
            take: limit,
        });

        if (target && legendaryRows.length === 0 && !isSignalAborted(input.signal)) {
            // Repli borné : tolère accent/faute de frappe sur le nom de l'objet légendaire.
            const fallback: LegendaryRow[] = await db.legendaryItem.findMany({
                where: baseWhere,
                select: {
                    ...LEGENDARY_SELECT,
                    crafters: scopedCrafters,
                },
                orderBy: { name: "asc" },
                take: limit,
            });
            legendaryRows = fallback;
        }

        const matchedLegendary = legendaryRows
            .filter((row) => !target || matchesSearchText(target, [row.name, row.category, row.jobRequired]))
            .slice(0, limit);

        const cards: CopilotCard[] = [];
        const usedTitles = new Set<string>();

        for (const row of matchedLegendary) {
            const crafters = row.crafters
                .map(crafterLabel)
                .filter(Boolean)
                .slice(0, 8);
            const facts: CopilotFact[] = [
                { label: "Métier requis", value: truncateText(row.jobRequired, 60) || "Inconnu" },
                { label: "Niveau", value: String(row.level) },
                { label: "Catégorie", value: truncateText(row.category, 60) || "Objet légendaire" },
                {
                    label: crafters.length > 0 ? "Artisans" : "Artisans de la guilde",
                    value: crafters.length > 0 ? truncateText(crafters.join(", "), 160) : "Aucun référencé",
                },
            ];
            cards.push({
                id: `crafts:item:${row.id}`,
                kind: "item",
                domain: "crafts",
                title: truncateText(row.name, 160) || "Objet légendaire",
                subtitle: "Objet légendaire",
                facts: facts.slice(0, COPILOT_LIMITS.factsMax),
                href: `/dashboard/${guildId}/services`,
            });
            usedTitles.add(normalizeForSearch(row.name));
        }

        const matchedJobs = Array.from(
            new Set(matchedLegendary.map((row) => row.jobRequired.trim()).filter(Boolean)),
        );
        const remaining = limit - cards.length;
        if (remaining > 0 && !isSignalAborted(input.signal)) {
            const serviceWhere = {
                guild: { discordGuildId: guildId },
                status: "ACTIVE" as const,
                // Pas de catégorie CRAFT dans l'enum réel : METIER + FORGEMAGIE couvrent l'artisanat.
                category: { in: ["METIER", "FORGEMAGIE"] as ("METIER" | "FORGEMAGIE")[] },
                ...(target
                    ? {
                          OR: [
                              { title: { contains: target, mode: "insensitive" as const } },
                              { description: { contains: target, mode: "insensitive" as const } },
                              { dofusItemName: { contains: target, mode: "insensitive" as const } },
                          ],
                      }
                    : {}),
            };

            let serviceRows: CraftServiceRow[] = await db.serviceListing.findMany({
                where: serviceWhere,
                select: CRAFT_SERVICE_SELECT,
                orderBy: { updatedAt: "desc" },
                take: remaining,
            });

            if (target && serviceRows.length === 0 && !isSignalAborted(input.signal)) {
                serviceRows = await db.serviceListing.findMany({
                    where: {
                        guild: { discordGuildId: guildId },
                        status: "ACTIVE",
                        category: { in: ["METIER", "FORGEMAGIE"] },
                    },
                    select: CRAFT_SERVICE_SELECT,
                    orderBy: { updatedAt: "desc" },
                    take: remaining,
                });
            }

            for (const row of serviceRows) {
                if (cards.length >= limit) break;
                if (isSignalAborted(input.signal)) break;
                const fields = [
                    row.title,
                    row.description ?? "",
                    row.dofusItemName ?? "",
                    row.questName ?? "",
                    row.dungeonName ?? "",
                    flattenJsonText(row.professions),
                ];
                if (target) {
                    const matchesTarget = matchesSearchText(target, fields);
                    const matchesJob = matchedJobs.some((job) => matchesSearchText(job, fields));
                    if (!matchesTarget && !matchesJob) continue;
                }
                if (usedTitles.has(normalizeForSearch(row.title))) continue;

                const artisan = truncateText(
                    row.profile.pseudoDofus || row.profile.discordNickname || "Membre",
                    60,
                );
                const facts: CopilotFact[] = [
                    { label: "Artisan", value: artisan },
                    { label: "Catégorie", value: CATEGORY_LABELS[row.category] ?? truncateText(row.category, 40) },
                ];
                if (row.price && row.price.trim()) {
                    facts.push({ label: "Prix", value: truncateText(row.price, 60) });
                }
                const subtitle = row.description ? truncateText(row.description, 300) : undefined;
                cards.push({
                    id: `crafts:service:${row.id}`,
                    kind: "service",
                    domain: "crafts",
                    title: truncateText(row.title, 160) || "Service d'artisanat",
                    ...(subtitle ? { subtitle } : {}),
                    facts: facts.slice(0, COPILOT_LIMITS.factsMax),
                    href: `/dashboard/${guildId}/services`,
                });
                usedTitles.add(normalizeForSearch(row.title));
            }
        }

        if (cards.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucun objet légendaire ni service d'artisanat ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucun objet légendaire avec un artisan référencé dans la guilde.",
                suggestions: target ? ["Voir tous les services d'artisanat", "Chercher par métier"] : [],
            };
        }

        const itemCount = cards.filter((card) => card.kind === "item").length;
        const serviceCount = cards.length - itemCount;
        const parts: string[] = [];
        if (itemCount > 0) parts.push(`${itemCount} objet${itemCount > 1 ? "s" : ""} légendaire${itemCount > 1 ? "s" : ""}`);
        if (serviceCount > 0) parts.push(`${serviceCount} service${serviceCount > 1 ? "s" : ""} d'artisanat`);
        return {
            cards,
            answer: `${parts.join(" et ")} trouvé${cards.length > 1 ? "s" : ""}.`,
            suggestions: [],
        };
    },
};
