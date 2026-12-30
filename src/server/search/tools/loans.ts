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

const LOAN_TYPE_LABELS: Record<string, string> = {
    KAMAS: "Kamas",
    STUFF: "Stuff / Équipement",
    RESSOURCES: "Ressources",
    AUTRE: "Autre",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type LoanProfile = { id: string; pseudoDofus: string | null; discordNickname: string | null };

type LoanRow = {
    id: string;
    type: string;
    status: string;
    description: string;
    amount: string | null;
    linkedItemName: string | null;
    dueDate: Date | null;
    lender: LoanProfile;
    borrower: LoanProfile;
};

const LOAN_SELECT = {
    id: true,
    type: true,
    status: true,
    description: true,
    amount: true,
    linkedItemName: true,
    dueDate: true,
    lender: {
        select: { id: true, pseudoDofus: true, discordNickname: true },
    },
    borrower: {
        select: { id: true, pseudoDofus: true, discordNickname: true },
    },
} as const;

function profileName(profile: LoanProfile): string {
    return truncateText(profile.pseudoDofus || profile.discordNickname || "Membre", 60);
}

function toCard(row: LoanRow, guildId: string): CopilotCard {
    const title = truncateText(row.linkedItemName || row.description || "Prêt", 160) || "Prêt";
    const subtitle = row.linkedItemName && row.description ? truncateText(row.description, 300) : undefined;
    const facts: CopilotFact[] = [
        { label: "Prêteur", value: profileName(row.lender) },
        { label: "Emprunteur", value: profileName(row.borrower) },
        { label: "Type", value: LOAN_TYPE_LABELS[row.type] ?? truncateText(row.type, 40) },
    ];
    if (row.amount && row.amount.trim()) {
        facts.push({ label: "Montant", value: truncateText(row.amount, 60) });
    } else if (row.dueDate) {
        facts.push({ label: "Échéance", value: formatDateFr(row.dueDate) });
    }
    return {
        id: `loans:${row.id}`,
        kind: "loan",
        domain: "loans",
        title,
        ...(subtitle ? { subtitle } : {}),
        facts: facts.slice(0, COPILOT_LIMITS.factsMax),
        href: `/dashboard/${guildId}/services`,
    };
}

export const loansTool: CopilotTool = {
    id: "loans",
    label: "Prêts de guilde",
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
        const author = (input.intent.filters.author ?? "").trim();

        const baseWhere = {
            guild: { discordGuildId: guildId },
            status: "ACTIVE" as const,
        };

        const rows: LoanRow[] = await db.guildLoan.findMany({
            where: target
                ? {
                      ...baseWhere,
                      OR: [
                          { linkedItemName: { contains: target, mode: "insensitive" } },
                          { description: { contains: target, mode: "insensitive" } },
                      ],
                  }
                : baseWhere,
            select: LOAN_SELECT,
            orderBy: { lentAt: "desc" },
            take: limit,
        });

        if (target && rows.length < limit && !isSignalAborted(input.signal)) {
            const fallback: LoanRow[] = await db.guildLoan.findMany({
                where: baseWhere,
                select: LOAN_SELECT,
                orderBy: { lentAt: "desc" },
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
                    !matchesSearchText(author, [
                        row.lender.pseudoDofus,
                        row.lender.discordNickname,
                        row.borrower.pseudoDofus,
                        row.borrower.discordNickname,
                    ])
                ) {
                    return false;
                }
                if (
                    target &&
                    !matchesSearchText(target, [
                        row.linkedItemName ?? "",
                        row.description,
                        LOAN_TYPE_LABELS[row.type] ?? row.type,
                    ])
                ) {
                    return false;
                }
                return true;
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucun prêt actif ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucun prêt actif en cours dans la guilde.",
                suggestions: target ? ["Voir tous les prêts actifs"] : [],
            };
        }

        const cards = filtered.map((row) => toCard(row, guildId));
        const label = target ? ` pour « ${truncateText(target, 60)} »` : "";
        return {
            answer: `${cards.length} prêt${cards.length > 1 ? "s" : ""} actif${cards.length > 1 ? "s" : ""}${label}.`,
            cards,
            suggestions: [],
        };
    },
};
