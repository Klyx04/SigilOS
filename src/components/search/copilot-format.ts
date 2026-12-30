/**
 * Règles pures d'affichage du copilote : libellés français des domaines,
 * formatage des sources et des faits, filtrage des valeurs reçues du serveur.
 * Aucun accès DOM ni état React — testable directement.
 */
import {
    COPILOT_DOMAINS,
    COPILOT_LIMITS,
    type CopilotCard,
    type CopilotFact,
    type CopilotSource,
    type CopilotSourceStatus,
    type SearchDomainId,
} from "@/lib/search/contract";
import type { CopilotClientFailureReason } from "@/lib/search/copilot-client";

export const COPILOT_DOMAIN_LABELS: Record<SearchDomainId, string> = {
    pages: "Pages",
    members: "Membres",
    guildRules: "Règlement de guilde",
    services: "Services",
    crafts: "Artisanat",
    loans: "Prêts",
    builds: "Galerie de Stuff",
    events: "Événements",
    missions: "Missions",
    polls: "Sondages",
    minigames: "Mini-Jeux",
    dofusProgress: "Objectifs Dofus",
    rushProgress: "Rush Sylvestre",
    dungeons: "Donjons & Quêtes",
    achievements: "Succès",
    docs: "Documentation",
    gameData: "Données de jeu",
    almanax: "Almanax",
    resources: "Ressources",
    commands: "Commandes",
    changelog: "Changelog",
    tracker: "Tracker",
};

const ALLOWED_DOMAINS = new Set<string>(COPILOT_DOMAINS);

const SOURCE_STATUS_LABELS: Record<Exclude<CopilotSourceStatus, "ok">, string> = {
    empty: "aucun résultat",
    timeout: "délai dépassé",
    error: "indisponible",
};

const COPILOT_ERROR_MESSAGES: Record<CopilotClientFailureReason, string | null> = {
    aborted: null,
    "invalid-query": "Reformule ta question",
    unauthenticated: "Session expirée ou accès refusé",
    forbidden: "Session expirée ou accès refusé",
    "rate-limited": "Trop de recherches d'un coup, réessaie dans un instant",
    server: "Recherche indisponible, réessaie",
    network: "Recherche indisponible, réessaie",
    "invalid-response": "Recherche indisponible, réessaie",
};

/** Chemin interne uniquement : pas de schéma, pas d'hôte, pas d'antislash. */
export function isInternalHref(href: string): boolean {
    if (typeof href !== "string") return false;
    if (!href.startsWith("/") || href.startsWith("//")) return false;
    if (href.includes("\\")) return false;
    if (/[\u0000-\u001f\u007f]/.test(href)) return false;
    return true;
}

export function normalizeFacts(facts: readonly CopilotFact[] | undefined | null): CopilotFact[] {
    if (!Array.isArray(facts)) return [];
    const normalized: CopilotFact[] = [];
    for (const fact of facts) {
        if (normalized.length >= COPILOT_LIMITS.factsMax) break;
        if (!fact || typeof fact.label !== "string" || typeof fact.value !== "string") continue;
        const label = fact.label.trim();
        const value = fact.value.trim();
        if (!label || !value) continue;
        normalized.push({ label, value });
    }
    return normalized;
}

export function formatFacts(facts: readonly CopilotFact[] | undefined | null): string[] {
    return normalizeFacts(facts).map((fact) => `${fact.label} : ${fact.value}`);
}

export function normalizeSuggestions(suggestions: readonly string[] | undefined | null): string[] {
    if (!Array.isArray(suggestions)) return [];
    const seen = new Set<string>();
    const normalized: string[] = [];
    for (const raw of suggestions) {
        if (normalized.length >= COPILOT_LIMITS.suggestionsMax) break;
        if (typeof raw !== "string") continue;
        const value = raw.trim();
        if (!value) continue;
        const key = value.toLocaleLowerCase("fr");
        if (seen.has(key)) continue;
        seen.add(key);
        normalized.push(value);
    }
    return normalized;
}

export function normalizeCards(cards: readonly CopilotCard[] | undefined | null): CopilotCard[] {
    if (!Array.isArray(cards)) return [];
    const normalized: CopilotCard[] = [];
    for (const card of cards) {
        if (normalized.length >= COPILOT_LIMITS.maxCards) break;
        if (!card || typeof card.title !== "string" || !card.title.trim()) continue;
        if (typeof card.href !== "string" || !isInternalHref(card.href)) continue;
        normalized.push({
            ...card,
            title: card.title.trim(),
            facts: normalizeFacts(card.facts),
        });
    }
    return normalized;
}

export function formatSource(source: CopilotSource): string | null {
    if (!source || typeof source.domain !== "string" || !ALLOWED_DOMAINS.has(source.domain)) {
        return null;
    }
    const label = COPILOT_DOMAIN_LABELS[source.domain as SearchDomainId];
    if (!label) return null;

    if (source.status === "ok") {
        const count = Number.isFinite(source.count) ? Math.max(0, Math.trunc(source.count)) : 0;
        return count > 0 ? `${label} (${count})` : `${label} (aucun résultat)`;
    }
    if (source.status === "empty" || source.status === "timeout" || source.status === "error") {
        return `${label} (${SOURCE_STATUS_LABELS[source.status]})`;
    }
    return null;
}

export function formatSources(sources: readonly CopilotSource[] | undefined | null): string[] {
    if (!Array.isArray(sources)) return [];
    const formatted: string[] = [];
    for (const source of sources) {
        const label = formatSource(source);
        if (label) formatted.push(label);
    }
    return formatted;
}

export function formatSourcesLine(sources: readonly CopilotSource[] | undefined | null): string {
    const parts = formatSources(sources);
    return parts.length > 0 ? `Sources : ${parts.join(", ")}` : "";
}

export function copilotErrorMessage(reason: CopilotClientFailureReason): string | null {
    const message = COPILOT_ERROR_MESSAGES[reason];
    return message === undefined ? "Recherche indisponible, réessaie" : message;
}
