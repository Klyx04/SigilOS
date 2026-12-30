/**
 * Exécuteur borné du copilote de recherche.
 *
 * Sélectionne les outils autorisés (`filterAuthorizedTools`, fail-closed) qui
 * correspondent aux domaines de l'intention, les exécute en parallèle avec
 * timeout + `AbortController`, plafonne et déduplique les cartes, fusionne par
 * rangs (RRF pondéré par la confiance et l'ordre des domaines), puis construit
 * la réponse complète. Aucune exception d'outil ne remonte à l'appelant.
 */
import {
    COPILOT_LIMITS,
    type CopilotCard,
    type CopilotResponse,
    type CopilotSource,
    type CopilotSourceStatus,
    type SearchDomainId,
    type SearchIntent,
} from "@/lib/search/contract";
import { normalizeSearchText } from "@/lib/search/normalize";
import {
    filterAuthorizedTools,
    type CopilotScope,
    type CopilotTool,
    type CopilotToolInput,
    type CopilotToolOutput,
} from "@/server/search/tool";

const RRF_K = 10;
const DOMAIN_WEIGHT_DECAY = 0.85;
const MAX_TOOL_ANSWERS = 2;
const MAX_ANSWER_LENGTH = 360;
const MAX_CARD_TITLE = 140;
const MAX_CARD_SUBTITLE = 200;
const MAX_FACT_LABEL = 60;
const MAX_FACT_VALUE = 160;
const MAX_SUGGESTION_LENGTH = 120;

type ToolRunResult =
    | { status: "ok"; output: CopilotToolOutput }
    | { status: "timeout" }
    | { status: "error" };

export type ExecuteCopilotSearchParams = {
    intent: SearchIntent;
    scope: CopilotScope;
    tools: readonly CopilotTool[];
    now?: Date;
    timeoutMs?: number;
};

/** Retire toute balise/angle et tout caractère de contrôle d'un texte court. */
function sanitizeText(value: unknown, maxLength: number): string {
    if (typeof value !== "string") return "";
    return value
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/[<>]/g, " ")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLength)
        .trim();
}

/** Seuls les chemins internes commençant par un slash unique sont acceptés. */
function isSafeInternalHref(href: unknown): href is string {
    if (typeof href !== "string" || href.length === 0 || href.length > 512) return false;
    if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/\\")) return false;
    if (href.includes("\\") || href.includes("://")) return false;
    if (/[\s\u0000-\u001f\u007f]/.test(href)) return false;
    return true;
}

function sanitizeCard(raw: CopilotCard | null | undefined): CopilotCard | null {
    if (!raw || typeof raw !== "object") return null;
    if (!isSafeInternalHref(raw.href)) return null;
    const title = sanitizeText(raw.title, MAX_CARD_TITLE);
    if (!title) return null;
    const kind = raw.kind;
    const domain = raw.domain;
    const id = sanitizeText(raw.id, 160) || `${kind}:${raw.href}`;
    const subtitle = sanitizeText(raw.subtitle, MAX_CARD_SUBTITLE);
    const facts = Array.isArray(raw.facts)
        ? raw.facts
              .slice(0, COPILOT_LIMITS.factsMax)
              .map((fact) => ({
                  label: sanitizeText(fact?.label, MAX_FACT_LABEL),
                  value: sanitizeText(fact?.value, MAX_FACT_VALUE),
              }))
              .filter((fact) => fact.label.length > 0 && fact.value.length > 0)
        : [];

    const card: CopilotCard = {
        id,
        kind,
        domain,
        title,
        href: raw.href,
    };
    if (subtitle) card.subtitle = subtitle;
    if (facts.length > 0) card.facts = facts;
    if (typeof raw.icon === "string" && isSafeInternalHref(raw.icon)) card.icon = raw.icon;
    return card;
}

async function runToolWithTimeout(
    tool: CopilotTool,
    input: Omit<CopilotToolInput, "signal">,
    timeoutMs: number,
): Promise<ToolRunResult> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const runPromise: Promise<ToolRunResult> = Promise.resolve()
        .then(() => tool.run({ ...input, signal: controller.signal }))
        .then((output) => ({ status: "ok" as const, output }))
        .catch(() => ({ status: "error" as const }));

    const timeoutPromise = new Promise<ToolRunResult>((resolve) => {
        timer = setTimeout(() => {
            controller.abort();
            resolve({ status: "timeout" });
        }, timeoutMs);
    });

    try {
        return await Promise.race([runPromise, timeoutPromise]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
}

function clampConfidence(confidence: number): number {
    if (!Number.isFinite(confidence)) return 0;
    return Math.max(0, Math.min(1, confidence));
}

function resolveTimeout(timeoutMs: number | undefined): number {
    if (typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0) return timeoutMs;
    return COPILOT_LIMITS.toolTimeoutMs;
}

function safeLimit(limit: number): number {
    if (!Number.isFinite(limit)) return 0;
    return Math.max(0, Math.min(Math.trunc(limit), COPILOT_LIMITS.perDomainCards));
}

function plural(count: number, singular: string, pluralForm: string): string {
    return count > 1 ? pluralForm : singular;
}

/**
 * Exécute la recherche bornée et retourne toujours une réponse conforme au
 * contrat `CopilotResponse` (jamais d'exception d'outil, jamais de HTML).
 */
export async function executeCopilotSearch({
    intent,
    scope,
    tools,
    timeoutMs,
}: ExecuteCopilotSearchParams): Promise<CopilotResponse> {
    const authorizedTools = filterAuthorizedTools(tools, scope.ctx);
    const toolByDomain = new Map<SearchDomainId, CopilotTool>();
    for (const tool of authorizedTools) {
        if (!toolByDomain.has(tool.id)) toolByDomain.set(tool.id, tool);
    }

    const selectedTools: CopilotTool[] = [];
    const seenDomains = new Set<SearchDomainId>();
    for (const domain of intent.domains) {
        if (seenDomains.has(domain)) continue;
        seenDomains.add(domain);
        if (selectedTools.length >= COPILOT_LIMITS.maxDomainsPerQuery) break;
        const tool = toolByDomain.get(domain);
        if (tool) selectedTools.push(tool);
    }

    const effectiveTimeout = resolveTimeout(timeoutMs);
    const perDomainLimit = safeLimit(COPILOT_LIMITS.perDomainCards);
    const toolInput: Omit<CopilotToolInput, "signal"> = {
        intent,
        scope,
        limit: perDomainLimit,
    };

    const tasks = selectedTools.map((tool) =>
        runToolWithTimeout(tool, toolInput, effectiveTimeout).then((result) => ({ tool, result })),
    );
    const settled = await Promise.allSettled(tasks);

    const sources: CopilotSource[] = [];
    const suggestions: string[] = [];
    const seenSuggestions = new Set<string>();
    const answerCandidates: { text: string; order: number }[] = [];
    const fallbackAnswers: { text: string; order: number }[] = [];
    const rankedCards = new Map<string, { card: CopilotCard; score: number; order: number }>();
    let candidateSequence = 0;
    let degraded = false;
    const confidence = clampConfidence(intent.confidence);

    for (let index = 0; index < selectedTools.length; index++) {
        const tool = selectedTools[index];
        const outcome = settled[index];
        if (!outcome || outcome.status === "rejected") {
            sources.push({ domain: tool.id, status: "error", count: 0 });
            degraded = true;
            continue;
        }

        const { result } = outcome.value;
        if (result.status === "timeout") {
            sources.push({ domain: tool.id, status: "timeout", count: 0 });
            degraded = true;
            continue;
        }
        if (result.status === "error") {
            sources.push({ domain: tool.id, status: "error", count: 0 });
            degraded = true;
            continue;
        }

        const output = result.output;
        const rawCards = Array.isArray(output?.cards) ? output.cards : [];
        if (rawCards.length > perDomainLimit) degraded = true;
        const limitedCards = rawCards.slice(0, perDomainLimit);
        const safeCards: CopilotCard[] = [];
        for (const rawCard of limitedCards) {
            const card = sanitizeCard(rawCard);
            if (card) {
                safeCards.push(card);
            } else {
                degraded = true;
            }
        }

        const domainIndex = Math.max(0, intent.domains.indexOf(tool.id));
        const weight = (1 + confidence) * Math.pow(DOMAIN_WEIGHT_DECAY, domainIndex);
        safeCards.forEach((card, cardIndex) => {
            const contribution = weight / (RRF_K + cardIndex + 1);
            const existing = rankedCards.get(card.id);
            if (existing) {
                existing.score += contribution;
            } else {
                rankedCards.set(card.id, {
                    card,
                    score: contribution,
                    order: candidateSequence++,
                });
            }
        });

        const count = safeCards.length;
        const status: CopilotSourceStatus = count > 0 ? "ok" : "empty";
        sources.push({ domain: tool.id, status, count });

        if (typeof output?.answer === "string") {
            const text = sanitizeText(output.answer, 240);
            if (text) {
                // Une phrase « aucun résultat » d'un outil vide ne doit jamais
                // précéder ou écraser la réponse positive d'un autre domaine.
                if (count > 0) answerCandidates.push({ text, order: index });
                else fallbackAnswers.push({ text, order: index });
            }
        }

        if (Array.isArray(output?.suggestions)) {
            for (const suggestion of output.suggestions) {
                if (suggestions.length >= COPILOT_LIMITS.suggestionsMax) break;
                const text = sanitizeText(suggestion, MAX_SUGGESTION_LENGTH);
                if (!text) continue;
                const key = normalizeSearchText(text);
                if (!key || seenSuggestions.has(key)) continue;
                seenSuggestions.add(key);
                suggestions.push(text);
            }
        }
    }

    const allRanked = [...rankedCards.values()].sort((left, right) => {
        if (right.score !== left.score) return right.score - left.score;
        return left.order - right.order;
    });
    if (allRanked.length > COPILOT_LIMITS.maxCards) degraded = true;
    const cards = allRanked.slice(0, COPILOT_LIMITS.maxCards).map((entry) => entry.card);

    const queryLabel = sanitizeText(intent.rawQuery, COPILOT_LIMITS.maxQueryLength);
    const contributions = (answerCandidates.length > 0 ? answerCandidates : fallbackAnswers)
        .sort((left, right) => left.order - right.order)
        .slice(0, MAX_TOOL_ANSWERS)
        .map((entry) => entry.text);
    let answer = sanitizeText(contributions.join(" "), MAX_ANSWER_LENGTH);

    if (!answer) {
        if (cards.length > 0) {
            answer = `${cards.length} ${plural(cards.length, "résultat", "résultats")} pour “${queryLabel || "ta recherche"}”`;
        } else {
            answer = `Aucun résultat pour “${queryLabel || "ta recherche"}”. Essaie un mot-clé plus simple ou une autre formulation.`;
        }
    } else if (contributions.join(" ").length > MAX_ANSWER_LENGTH) {
        answer = `${answer.replace(/…$/, "").slice(0, MAX_ANSWER_LENGTH - 1).trimEnd()}…`;
    }

    return {
        query: queryLabel,
        answer,
        cards,
        sources,
        suggestions,
        degraded,
    };
}
