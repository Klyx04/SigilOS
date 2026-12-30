import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard, type CopilotFact } from "@/lib/search/contract";
import { clampToolLimit, isSignalAborted, matchesSearchText, truncateText } from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const GAME_LABELS: Record<string, string> = {
    guesser: "Sigil-Guesser",
    bomb: "Sigil-Bomb",
    kerubim: "L'Atelier de Kerubim",
};

const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

type MiniGameRow = { gameId: string; maintenanceMsg: string | null };

const GAME_SELECT = { gameId: true, maintenanceMsg: true } as const;

export const minigamesTool: CopilotTool = {
    id: "minigames",
    label: "Mini-jeux",
    canRun(ctx) {
        try {
            return ctx?.isAuthenticated === true && ctx?.isMember === true && ctx?.canViewMiniGames === true;
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const limit = clampToolLimit(input.limit);
        const guildId = input.scope.guildId;
        const target = (input.intent.filters.target ?? "").trim();

        // `MiniGameStatus` est une table globale (pas de colonne guilde) : la garde
        // `canViewMiniGames` (permission + module de la guilde) porte le cloisonnement.
        const rows: MiniGameRow[] = await db.miniGameStatus.findMany({
            where: { isEnabled: true },
            select: GAME_SELECT,
            orderBy: { gameId: "asc" },
            take: limit,
        });

        const filtered = rows
            .filter((row) => {
                if (isSignalAborted(input.signal)) return false;
                const label = GAME_LABELS[row.gameId] ?? row.gameId;
                return !target || matchesSearchText(target, [label, row.gameId]);
            })
            .slice(0, limit);

        if (filtered.length === 0) {
            return {
                cards: [],
                answer: target
                    ? `Aucun mini-jeu actif ne correspond à « ${truncateText(target, 60)} ».`
                    : "Aucun mini-jeu actif pour le moment.",
                suggestions: [],
            };
        }

        const cards: CopilotCard[] = filtered.map((row) => {
            const label = GAME_LABELS[row.gameId] ?? truncateText(row.gameId, 40);
            const facts: CopilotFact[] = [{ label: "Statut", value: "Actif" }];
            if (row.maintenanceMsg && row.maintenanceMsg.trim()) {
                facts.push({ label: "Note", value: truncateText(row.maintenanceMsg, 80) });
            }
            return {
                id: `minigames:${truncateText(row.gameId, 40)}`,
                kind: "minigame",
                domain: "minigames",
                title: label,
                subtitle: "Mini-jeu de guilde",
                facts: facts.slice(0, COPILOT_LIMITS.factsMax),
                href: `/dashboard/${guildId}/mini-jeux`,
            };
        });

        return {
            cards,
            answer: `${cards.length} mini-jeu${cards.length > 1 ? "x" : ""} actif${cards.length > 1 ? "s" : ""}.`,
            suggestions: [],
        };
    },
};
