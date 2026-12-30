import { db } from "@/lib/prisma";
import { COPILOT_LIMITS, type CopilotCard } from "@/lib/search/contract";
import {
    isSignalAborted,
    stripHtmlToText,
    truncateText,
} from "@/lib/search/tool-helpers";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

const RULES_EXCERPT_MAX = 600;
const EMPTY_OUTPUT: CopilotToolOutput = { cards: [], suggestions: [] };

export const guildRulesTool: CopilotTool = {
    id: "guildRules",
    label: "Règlement de guilde",
    canRun(ctx) {
        try {
            // Le règlement vit dans le module Présentation (onglet `?tab=reglement` du hub).
            return (
                ctx?.isAuthenticated === true &&
                ctx?.isMember === true &&
                ctx?.canViewPresentation === true
            );
        } catch {
            return false;
        }
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;
        const guildId = input.scope.guildId;

        const config: { name: string; presentationInternalRules: string | null } | null =
            await db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { name: true, presentationInternalRules: true },
            });

        if (isSignalAborted(input.signal)) return EMPTY_OUTPUT;

        const excerpt = stripHtmlToText(config?.presentationInternalRules, RULES_EXCERPT_MAX);
        if (!config || !excerpt) {
            return {
                cards: [],
                answer: "Aucun règlement intérieur n'est renseigné pour cette guilde.",
                suggestions: [],
            };
        }

        const card: CopilotCard = {
            id: `guildRules:${guildId}`,
            kind: "page",
            domain: "guildRules",
            title: "Règlement intérieur",
            subtitle: excerpt,
            facts: [
                {
                    label: "Guilde",
                    value: truncateText(config.name, 80) || "Guilde",
                },
            ].slice(0, COPILOT_LIMITS.factsMax),
            href: `/dashboard/${guildId}/guild-hub?tab=reglement`,
        };

        return {
            cards: [card],
            answer: "Voici un extrait du règlement intérieur de la guilde.",
            suggestions: ["Ouvrir le règlement complet"],
        };
    },
};
