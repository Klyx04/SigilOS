/**
 * Outil `pages` du copilote : recherche dans le registre unique des pages du
 * dashboard, filtré par les permissions réelles du contexte (`visible(ctx)`).
 */
import { COPILOT_LIMITS, type CopilotCard } from "@/lib/search/contract";
import {
    FRENCH_STOPWORDS,
    isFuzzyTokenMatch,
    normalizeSearchText,
    tokenizeSearchText,
} from "@/lib/search/normalize";
import { PAGE_REGISTRY, type DashboardPageDefinition } from "@/lib/search/page-registry";
import type { UserContext } from "@/server/actions/user-actions";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";

type IndexedPage = {
    page: DashboardPageDefinition;
    titleNormalized: string;
    phrases: string[];
    tokens: Set<string>;
};

function buildPageIndex(): IndexedPage[] {
    return PAGE_REGISTRY.map((page) => {
        const titleNormalized = normalizeSearchText(page.title);
        const keywordPhrases = page.keywords
            .map((keyword) => normalizeSearchText(keyword))
            .filter(Boolean);
        const phrases = [titleNormalized, ...keywordPhrases].filter(Boolean);
        const tokens = new Set<string>();
        for (const phrase of phrases) {
            for (const token of phrase.split(" ")) {
                if (token.length > 1 && !FRENCH_STOPWORDS.has(token)) tokens.add(token);
            }
        }
        return { page, titleNormalized, phrases, tokens };
    });
}

const PAGE_INDEX = buildPageIndex();

function safeLimit(limit: number): number {
    if (!Number.isFinite(limit)) return 0;
    return Math.max(0, Math.min(Math.trunc(limit), COPILOT_LIMITS.perDomainCards));
}

function canRun(ctx: UserContext): boolean {
    return ctx.isAuthenticated === true && ctx.isMember === true;
}

function scorePage(index: IndexedPage, normalizedQuery: string, queryTokens: string[]): number {
    let score = 0;
    const paddedQuery = ` ${normalizedQuery} `;

    for (const token of queryTokens) {
        if (index.tokens.has(token)) {
            score += 2;
            continue;
        }
        for (const candidate of index.tokens) {
            if (isFuzzyTokenMatch(token, candidate)) {
                score += 1;
                break;
            }
        }
    }

    if (index.titleNormalized && paddedQuery.includes(` ${index.titleNormalized} `)) {
        score += 4;
    }
    if (normalizedQuery && index.phrases.includes(normalizedQuery)) {
        score += 5;
    }

    return score;
}

export const pagesTool: CopilotTool = {
    id: "pages",
    label: "Pages",

    canRun,

    async run({ intent, scope, limit }: CopilotToolInput): Promise<CopilotToolOutput> {
        if (!canRun(scope.ctx)) return { cards: [] };
        const maxCards = safeLimit(limit);
        if (maxCards === 0) return { cards: [] };

        const normalizedQuery = intent.normalizedQuery || normalizeSearchText(intent.rawQuery);
        const queryTokens = tokenizeSearchText(intent.rawQuery).filter(
            (token) => token.length > 1 && !FRENCH_STOPWORDS.has(token),
        );
        if (!normalizedQuery) return { cards: [] };

        const matches = PAGE_INDEX.filter((entry) => {
            try {
                return entry.page.visible(scope.ctx) === true;
            } catch {
                return false;
            }
        })
            .map((entry, registryIndex) => ({
                entry,
                registryIndex,
                score: scorePage(entry, normalizedQuery, queryTokens),
            }))
            .filter((candidate) => candidate.score > 0)
            .sort((left, right) => right.score - left.score || left.registryIndex - right.registryIndex)
            .slice(0, maxCards);

        const cards: CopilotCard[] = matches.map(({ entry }) => {
            const page = entry.page;
            const href = page.href(scope.guildId);
            return {
                id: `page:${page.id}`,
                kind: "page",
                domain: "pages",
                title: page.title,
                subtitle: page.category,
                facts: [
                    { label: "Section", value: page.category },
                    { label: "Type", value: "Page du dashboard" },
                ],
                href,
                ...(page.icon ? { icon: page.icon } : {}),
            };
        });

        if (cards.length === 0) return { cards: [] };
        const pluralSuffix = cards.length > 1 ? "s" : "";
        return {
            answer: `${cards.length} page${pluralSuffix} du dashboard trouvée${pluralSuffix}.`,
            cards,
        };
    },
};
