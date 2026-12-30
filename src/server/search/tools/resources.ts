/**
 * Outil copilote `resources` — catégories et liens utiles de la guilde.
 *
 * Fail-closed : `canRun` exige `canViewResources`. La requête est filtrée sur
 * l'identifiant interne `GuildConfig.id` résolu côté serveur. Aucune URL
 * externe n'est exposée comme `href` de carte : les cartes ouvrent la page
 * Ressources interne, les liens restent sur cette page.
 */
import type { CopilotCard, CopilotFact } from "@/lib/search/contract";
import { db } from "@/lib/prisma";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";
import type { UserContext } from "@/server/actions/user-actions";
import {
    clampLimit,
    isInternalHref,
    resolveGuildConfigId,
    resolveSearchTerm,
    sanitizeText,
    scoreSearch,
    truncateText,
} from "./_helpers";

export const resourcesTool: CopilotTool = {
    id: "resources",
    label: "Ressources utiles",
    canRun(ctx: UserContext): boolean {
        return Boolean(ctx?.isAuthenticated && ctx.canViewResources);
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        const { intent, scope, limit } = input;
        const term = resolveSearchTerm(intent);
        if (!term || !scope?.guildId) return { cards: [] };
        if (scope.ctx?.canViewResources !== true) return { cards: [] };

        const internalGuildId = await resolveGuildConfigId(scope.guildId);
        if (!internalGuildId) return { cards: [] };

        const categories = await db.resourceCategory.findMany({
            where: { guildId: internalGuildId },
            include: { links: { orderBy: { order: "asc" } } },
            orderBy: { order: "asc" },
            take: 200,
        });

        const maxCards = clampLimit(limit);
        const scored: Array<{ card: CopilotCard; score: number }> = [];
        const href = `/dashboard/${scope.guildId}/ressources?tab=links`;

        for (const category of categories) {
            const categoryLabel = sanitizeText(category.label, 80);
            for (const link of category.links ?? []) {
                const title = sanitizeText(link.title, 120);
                const description = sanitizeText(link.description, 140);
                const haystack = `${title} ${description} ${categoryLabel}`;
                const score = scoreSearch(haystack, term);
                if (score <= 0) continue;
                const facts: CopilotFact[] = [{ label: "Catégorie", value: categoryLabel || "Ressources" }];
                if (description) facts.push({ label: "Description", value: description });
                if (link.isOfficial === true) facts.push({ label: "Type", value: "Lien officiel" });
                const card: CopilotCard = {
                    id: `resource:${truncateText(sanitizeText(link.id, 80), 80)}`,
                    kind: "resource",
                    domain: "resources",
                    title: title || "Ressource",
                    subtitle: categoryLabel || "Ressources",
                    facts: facts.slice(0, 4),
                    href: isInternalHref(href) ? href : `/dashboard/${scope.guildId}/ressources`,
                };
                scored.push({ card, score });
            }
        }

        scored.sort((a, b) => b.score - a.score || a.card.title.localeCompare(b.card.title, "fr"));
        const seen = new Set<string>();
        const cards: CopilotCard[] = [];
        for (const entry of scored) {
            if (seen.has(entry.card.id)) continue;
            seen.add(entry.card.id);
            cards.push(entry.card);
            if (cards.length >= maxCards) break;
        }

        if (cards.length === 0) return { cards: [] };
        return {
            answer:
                cards.length === 1
                    ? `Ressource utile — ${cards[0].title} (${cards[0].subtitle}).`
                    : `${cards.length} ressources utiles trouvées — ${cards[0].title}.`,
            cards,
        };
    },
};
