/**
 * Cache mémoire court des réponses STRICTEMENT publiques (vague 4).
 *
 * Seuls les domaines de référence (`gameData`, `almanax`) sont mis en cache,
 * avec une clé qui inclut la requête normalisée, la guilde (les liens de cartes
 * contiennent le guildId), la signature de permissions et la date (almanax).
 * Aucune donnée privée de guilde, aucun texte de requête en clair dans un log,
 * aucune réponse dégradée mise en cache.
 */
import { normalizeSearchText } from "@/lib/search/normalize";
import { formatParisYmd } from "@/lib/search/intent";
import type { CopilotResponse, SearchDomainId, SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";

export const PUBLIC_CACHE_DOMAINS: readonly SearchDomainId[] = ["gameData", "almanax"];

export function isPublicCacheableIntent(intent: Pick<SearchIntent, "domains">): boolean {
    return (
        Array.isArray(intent.domains) &&
        intent.domains.length > 0 &&
        intent.domains.every((domain) => PUBLIC_CACHE_DOMAINS.includes(domain))
    );
}

function permissionSignature(ctx: UserContext): string {
    return [
        ctx.canViewEncyclopedie === true,
        ctx.canViewQuests === true,
        ctx.canViewResources === true,
    ]
        .map((enabled) => (enabled ? "1" : "0"))
        .join("");
}

export function buildPublicCacheKey(
    intent: Pick<SearchIntent, "domains" | "rawQuery">,
    guildId: string,
    ctx: UserContext,
    now: Date = new Date(),
): string | null {
    if (!isPublicCacheableIntent(intent)) return null;
    const normalizedQuery = normalizeSearchText(intent.rawQuery);
    if (!normalizedQuery) return null;
    const domains = [...intent.domains].sort().join(",");
    const datePart = intent.domains.includes("almanax") ? formatParisYmd(now) : "";
    return `${domains}|${normalizedQuery}|${guildId}|${permissionSignature(ctx)}|${datePart}`;
}

type CacheEntry = { response: CopilotResponse; expiresAt: number };

export type PublicResponseCache = {
    get(key: string, now?: number): CopilotResponse | null;
    set(key: string, response: CopilotResponse, now?: number): void;
    clear(): void;
    size(): number;
};

export function createPublicResponseCache(options: { ttlMs?: number; maxEntries?: number } = {}): PublicResponseCache {
    const ttlMs = Math.max(1, options.ttlMs ?? 5 * 60_000);
    const maxEntries = Math.max(1, options.maxEntries ?? 300);
    const entries = new Map<string, CacheEntry>();

    return {
        get(key: string, now: number = Date.now()): CopilotResponse | null {
            const hit = entries.get(key);
            if (!hit) return null;
            if (hit.expiresAt <= now) {
                entries.delete(key);
                return null;
            }
            return hit.response;
        },
        set(key: string, response: CopilotResponse, now: number = Date.now()): void {
            if (!response || response.degraded) return;
            if (!entries.has(key) && entries.size >= maxEntries) {
                const oldest = entries.keys().next().value;
                if (oldest !== undefined) entries.delete(oldest);
            }
            entries.set(key, { response, expiresAt: now + ttlMs });
        },
        clear(): void {
            entries.clear();
        },
        size(): number {
            return entries.size;
        },
    };
}

/** Instance partagée par la route API (mémoire bornée du processus Next). */
export const publicResponseCache = createPublicResponseCache();
