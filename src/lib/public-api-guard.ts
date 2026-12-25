/**
 * Décisions pures du garde-fou anti-abus API (Lot B) :
 *  - anti-hotlink / anti-branchement navigateur (`isForeignBrowserRequest`) ;
 *  - plan de quota distribué coûté + ticket de passage (`planPublicApiRequest`).
 *
 * Aucun état, aucun I/O : testable dans `tests/unit/public-api-guard.test.ts`.
 */
import { findPublicApiRoute, publicApiRateLimitPerMinute } from "./public-api-routes";

/** Sans ticket de passage valide, un appel JSON anonyme est plafonné à 20 points/min. */
export const PUBLIC_API_NO_PASS_LIMIT_PER_MINUTE = 20;
/** Plafond journalier par IP (points pondérés), toutes routes JSON publiques confondues. */
export const PUBLIC_API_DAILY_POINT_CAP = 5000;

const KNOWN_BOT_UA =
    /(googlebot|google-inspectiontool|googleother|bingbot|duckduckbot|discordbot|twitterbot|slackbot|facebookexternalhit|linkedinbot|telegrambot)/i;

/** Robots/crawlers connus : jamais bloqués par l'anti-hotlink (ce n'est pas une frontière de sécurité). */
export function isKnownBotUserAgent(userAgent: string | null | undefined): boolean {
    return !!userAgent && KNOWN_BOT_UA.test(userAgent);
}

function hostnameOfUrl(raw: string): string | null {
    try {
        return new URL(raw).hostname.toLowerCase();
    } catch {
        return null;
    }
}

function hostnameOfHostHeader(host: string): string {
    const parsed = hostnameOfUrl(`http://${host}`);
    return (parsed ?? host.split(":")[0] ?? "").toLowerCase();
}

function isAllowedHost(hostname: string, requestHostname: string): boolean {
    if (!hostname) return false;
    if (hostname === requestHostname) return true;
    if (hostname === "sigilos.fr" || hostname.endsWith(".sigilos.fr")) return true;
    const isLocal = (h: string) => h === "localhost" || h === "127.0.0.1";
    if (isLocal(hostname) && isLocal(requestHostname)) return true;
    return false;
}

type HeadersLike = { get(name: string): string | null };

/**
 * Vrai si la requête vient du **navigateur** d'un **autre site** (hotlink d'image,
 * `fetch` d'un site tiers…). Les appels serveur (Discord, Googlebot, crons, `curl`)
 * n'envoient pas `Sec-Fetch-Site`/`Origin` et restent autorisés ; les bots connus sont
 * explicitement exemptés (Googlebot images, embeds Discord).
 */
export function isForeignBrowserRequest(headers: HeadersLike, requestHost: string | null): boolean {
    if (isKnownBotUserAgent(headers.get("user-agent"))) return false;
    // Une navigation top-level de document (lien cliqué depuis Discord/Google vers une
    // page ou une image) n'est pas un hotlink. Une iframe/object (mode navigate aussi,
    // mais dest ≠ document) reste bloqué : sinon un site tiers intègre nos images/API.
    const mode = (headers.get("sec-fetch-mode") ?? "").trim().toLowerCase();
    const dest = (headers.get("sec-fetch-dest") ?? "").trim().toLowerCase();
    if (mode === "navigate" && dest === "document") return false;
    const requestHostname = hostnameOfHostHeader(requestHost ?? "");
    const site = (headers.get("sec-fetch-site") ?? "").trim().toLowerCase();
    if (site === "cross-site") return true;

    const origin = headers.get("origin");
    if (origin) {
        if (origin === "null") return true;
        const host = hostnameOfUrl(origin);
        if (!host || !isAllowedHost(host, requestHostname)) return true;
    }

    // Vieux navigateurs sans Fetch Metadata : le Referer étranger suffit à qualifier le hotlink.
    if (!site) {
        const referer = headers.get("referer");
        if (referer) {
            const host = hostnameOfUrl(referer);
            if (!host || !isAllowedHost(host, requestHostname)) return true;
        }
    }
    return false;
}

export interface PublicApiQuotaPlan {
    bucket: string;
    cost: number;
    limitPerMinute: number;
    passRequired: boolean;
    passSatisfied: boolean;
    dailyCap: number;
}

/**
 * Plan de quota distribué pour une route API publique :
 *  - `null` → pas de quota Redis (assets/storage à haute fréquence, crons, webhooks,
 *    ingestion machine, Discord interactions : ils gardent leurs propres gardes) ;
 *  - sinon coût pondéré + plafond minute (divisé par 4 sans ticket : 20 pts/min) et
 *    plafond journalier par IP.
 */
export function planPublicApiRequest(
    method: string,
    pathname: string,
    opts: { hasSession: boolean; hasValidPass: boolean },
): PublicApiQuotaPlan | null {
    const route = findPublicApiRoute(method, pathname);
    if (!route || !route.distributedQuota) return null;

    const cost = Math.max(1, Math.min(Math.trunc(route.cost ?? 1), 50));
    const baseLimit = publicApiRateLimitPerMinute(pathname);
    const passSatisfied = !route.passRequired || opts.hasSession || opts.hasValidPass;
    const limitPerMinute = passSatisfied ? baseLimit : Math.min(baseLimit, PUBLIC_API_NO_PASS_LIMIT_PER_MINUTE);

    return {
        bucket: pathname.split("/")[2] ?? "api",
        cost,
        limitPerMinute,
        passRequired: !!route.passRequired,
        passSatisfied,
        dailyCap: PUBLIC_API_DAILY_POINT_CAP,
    };
}
