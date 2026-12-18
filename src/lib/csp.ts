import { randomBytes } from "crypto";

/**
 * CSP nonce-based — Construction de la politique de sécurité de contenu.
 *
 * But : retirer `'unsafe-inline'` de `script-src` en le remplaçant par un nonce
 * aléatoire par requête. Next.js 16 gère nativement ce nonce : il lit la CSP de
 * la REQUÊTE entrante (`content-security-policy` OU
 * `content-security-policy-report-only`) via `getScriptNonceFromHeader()`
 * (node_modules/next/dist/server/app-render/get-script-nonce-from-header.js)
 * et l'applique à ses scripts d'hydratation inline.
 *
 * Le proxy (src/proxy.ts) est responsable d'injecter la CSP dans la requête
 * (pour Next) ET dans la réponse (pour le navigateur). Ce module est purement
 * descriptif : il ne fait AUCUN I/O et peut être testé unitairement.
 *
 * Mode : `CSP_ENFORCE=true` → header `Content-Security-Policy` (enforce).
 * Sinon → `Content-Security-Policy-Report-Only` (dev/tests) ; en production,
 * `validateEnv` refuse désormais de démarrer sans `CSP_ENFORCE=true`.
 */

export type CspMode = "report-only" | "enforce";

export const CSP_HEADER_ENFORCE = "Content-Security-Policy";
export const CSP_HEADER_REPORT_ONLY = "Content-Security-Policy-Report-Only";

/**
 * Génère un nonce aléatoire par requête (16 octets, base64url — zéro padding).
 * Le pool de caractères contient uniquement [A-Za-z0-9_-] → compatible avec le
 * regex de Next `CSP_NONCE_SOURCE_REGEX` (/^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/).
 */
export function generateCspNonce(): string {
    return randomBytes(16).toString("base64url");
}

interface BuildCspOptions {
    nonce: string;
    enforce: boolean;
}

/**
 * Origine du relais Dofusbook configuré (`DOFUSBOOK_CF_WORKER_URL`) : worker Cloudflare,
 * tunnel maison (`cloudflared`/Tailscale) ou domaine personnalisé. Déduite de l'env pour
 * que `connect-src` suive automatiquement le relais réellement utilisé — sinon une URL
 * changée sans toucher au CSP casse l'actualisation des builds en silence.
 * Fonction pure (pas d'I/O), valeur invalide → ignorée.
 */
export function dofusbookRelayOrigin(raw = process.env.DOFUSBOOK_CF_WORKER_URL): string | null {
    const cleaned = (raw || "").trim().replace(/^['"]|['"]$/g, "");
    if (!cleaned) return null;
    try {
        const url = new URL(cleaned);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        return `${url.protocol}//${url.host}`;
    } catch {
        return null;
    }
}

/**
 * Construit la CSP complète.
 *
 * ⚠️ `style-src 'unsafe-inline'` DOIT rester : Next.js en a besoin pour son
 * injection de styles au runtime. On ne retire QUE `'unsafe-inline'` de
 * `script-src`.
 */
export function buildCsp({ nonce, enforce }: BuildCspOptions): {
    headerName: string;
    headerValue: string;
    mode: CspMode;
} {
    const isProd = process.env.NODE_ENV === "production";
    /** Origine du relais Dofusbook configuré (null si non configuré/invalide). */
    const relayOrigin = dofusbookRelayOrigin();

    // ─── img-src — adapté à next.config.ts remotePatterns ───────────────────
    const imgSrc = [
        "'self'",
        "data:",
        "blob:",
        "https://cdn.discordapp.com",
        "https://metamob.fr https://www.metamob.fr",
        "https://api.dofusdu.de https://api.dofusdb.fr",
        "https://dofusdb.s3.eu-west-3.amazonaws.com https://dofusdb.fr https://static.dofusdb.fr",
        "https://www.dofusbook.net https://static.dofusbook.net https://s.d-bk.net",
        "https://static.ankama.com https://www.ankama.com https://www.dofus.com",
        "https://www.dofuspourlesnoobs.com",
        "https://static-cdn.jtvnw.net",
        "https://i.ytimg.com",
        "https://dofusskinmanga.com",
        "https://barbofus.com https://www.barbofus.com https://static.barbofus.com",
        "https://www.google.com https://*.gstatic.com",
        "https://cdn.static.dofensive.com", // icônes de sorts Dofensive (fiches boss / simulation)
        "https://images.unsplash.com",
        "https://i.imgur.com",
        "https://unavatar.io", // avatars Createurs (YT/Twitch)
        "https://icons.duckduckgo.com", // favicons des liens éditoriaux des blocs Rush (image seule)
        "https://media.discordapp.net", // miroir fallback avatars Discord (#23)
    ].join(" ");

    // ─── connect-src — Sentry (loader + tunnel) + WebSocket + CDN d'images ──
    // Les images/avatars sont parfois chargés via `fetch()` (probe de validité
    // d'avatar, préchargement, revalidation du Service Worker). Sans ces hosts,
    // le `fetch()` cross-origin est bloqué par `connect-src` → image cassée /
    // placeholder. On aligne donc `connect-src` sur les CDN de `img-src`.
    const connectSrc = [
        "'self'",
        "https://*.sentry.io https://sentry.io",
        "wss://*.sigilos.fr",
        // WebSocket local de développement uniquement : jamais en production.
        ...(isProd ? [] : ["wss://localhost:*"]),
        // CDN d'images chargés par fetch() (probes d'avatars/items, SW revalidate)
        "https://cdn.discordapp.com https://media.discordapp.net",
        "https://api.dofusdu.de https://api.dofusdb.fr https://static.dofusdb.fr https://dofusdb.s3.eu-west-3.amazonaws.com https://dofusdb.fr",
        "https://www.dofusbook.net https://static.dofusbook.net https://s.d-bk.net",
        "https://cdn.static.dofensive.com",
        "https://i.imgur.com https://images.unsplash.com https://unavatar.io",
        "https://static.ankama.com https://www.ankama.com https://www.dofus.com https://www.dofuspourlesnoobs.com",
        "https://static-cdn.jtvnw.net https://i.ytimg.com",
        "https://dofusskinmanga.com https://barbofus.com https://www.barbofus.com https://static.barbofus.com",
        "https://www.google.com https://*.gstatic.com",
        // Relais Dofusbook : le NAVIGATEUR du membre y appelle l'API Dofusbook via une URL
        // signée (Dofusbook refuse les clients « serveur » : Node/undici, .NET, Playwright,
        // et même l'égress Cloudflare des Workers → 403 « Sorry, you have been blocked »).
        // Sans cette entrée, la requête est bloquée dès que CSP_ENFORCE=true (et signalée sinon).
        // L'origine est déduite de DOFUSBOOK_CF_WORKER_URL pour suivre le relais réellement
        // configuré (worker CF, tunnel `cloudflared`/Tailscale, domaine perso).
        // En production, seule l'origine EXACTE du relais est autorisée : le wildcard
        // `https://*.workers.dev` ouvrirait une exfiltration vers n'importe quel Worker
        // tiers. En dev/test, il couvre les relais de test (`wrangler dev`, workers.dev).
        ...(isProd ? [] : ["https://*.workers.dev"]),
        ...(relayOrigin ? [relayOrigin] : []),
        // Worker local de développement (`wrangler dev`) — jamais en production.
        ...(isProd ? [] : ["http://127.0.0.1:* http://localhost:*"]),
    ]
        .filter((entry, index, all) => entry && all.indexOf(entry) === index)
        .join(" ");

    // ─── script-src — nonce-based, PLUS aucun 'unsafe-inline' ──────────────
    // 'unsafe-eval' uniquement en dev (comme avant). Sentry loader externe.
    const scriptSrc = [
        "'self'",
        `'nonce-${nonce}'`,
        ...(isProd ? [] : ["'unsafe-eval'"]),
        "https://cdn.sentry.io",
    ].join(" ");

    const csp = [
        "default-src 'self'",
        // Next.js exige 'unsafe-inline' pour son injection de styles runtime — ne pas retirer.
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        `script-src ${scriptSrc}`,
        `img-src ${imgSrc}`,
        `connect-src ${connectSrc}`,
        "media-src 'self' blob:",
        "worker-src 'self' blob:",
        // Strict: no iframes allowed (remplace X-Frame-Options: DENY)
        "frame-ancestors 'none'",
        "frame-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        // Report CSP violations to our own structured endpoint (F-29).
        // `report-to` exige un en-tête Report-To que l'on n'émet pas : seule
        // la directive historique `report-uri` est active.
        "report-uri /api/csp-report",
    ].join("; ");

    const mode: CspMode = enforce ? "enforce" : "report-only";
    const headerName = enforce ? CSP_HEADER_ENFORCE : CSP_HEADER_REPORT_ONLY;

    return { headerName, headerValue: csp, mode };
}