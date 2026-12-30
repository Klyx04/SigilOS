/**
 * Métriques anonymes du copilote (vague 4).
 *
 * Compteurs agrégés par domaine (succès / vide / timeout / erreur, durée
 * totale et maximale). Jamais de texte de requête, jamais d'identifiant
 * utilisateur ou de guilde : uniquement ce qui sert à régler les plafonds.
 */
import type { CopilotResponse, CopilotSourceStatus, SearchDomainId } from "@/lib/search/contract";

export type CopilotDomainMetric = {
    calls: number;
    ok: number;
    empty: number;
    timeout: number;
    error: number;
    totalMs: number;
    maxMs: number;
};

export type CopilotMetricsSnapshot = {
    totalSearches: number;
    degraded: number;
    domains: Partial<Record<SearchDomainId, CopilotDomainMetric>>;
};

function emptyMetric(): CopilotDomainMetric {
    return { calls: 0, ok: 0, empty: 0, timeout: 0, error: 0, totalMs: 0, maxMs: 0 };
}

function statusBucket(status: CopilotSourceStatus): keyof Pick<CopilotDomainMetric, "ok" | "empty" | "timeout" | "error"> {
    if (status === "ok" || status === "empty" || status === "timeout" || status === "error") return status;
    return "error";
}

export type CopilotMetrics = {
    record(input: { response: Pick<CopilotResponse, "sources" | "degraded">; durationMs: number }): void;
    snapshot(): CopilotMetricsSnapshot;
    reset(): void;
};

export function createCopilotMetrics(): CopilotMetrics {
    let totalSearches = 0;
    let degraded = 0;
    const domains = new Map<SearchDomainId, CopilotDomainMetric>();

    return {
        record(input): void {
            totalSearches += 1;
            if (input.response.degraded) degraded += 1;
            const duration =
                Number.isFinite(input.durationMs) && input.durationMs > 0 ? Math.round(input.durationMs) : 0;
            for (const source of input.response.sources ?? []) {
                const current = domains.get(source.domain) ?? emptyMetric();
                current.calls += 1;
                current[statusBucket(source.status)] += 1;
                current.totalMs += duration;
                current.maxMs = Math.max(current.maxMs, duration);
                domains.set(source.domain, current);
            }
        },
        snapshot(): CopilotMetricsSnapshot {
            const snapshotDomains: Partial<Record<SearchDomainId, CopilotDomainMetric>> = {};
            for (const [domain, metric] of [...domains.entries()].sort(([left], [right]) =>
                left < right ? -1 : left > right ? 1 : 0,
            )) {
                snapshotDomains[domain] = { ...metric };
            }
            return { totalSearches, degraded, domains: snapshotDomains };
        },
        reset(): void {
            totalSearches = 0;
            degraded = 0;
            domains.clear();
        },
    };
}

/** Instance partagée par la route API. */
export const copilotMetrics = createCopilotMetrics();
