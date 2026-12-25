/**
 * Liste blanche **exacte** des routes API publiques (accessibles sans session).
 *
 * Règle : une route `/api/*` est **privée par défaut**. Elle n'est accessible sans
 * session que si elle figure ici avec sa **méthode** HTTP et un motif ancré.
 * Fini les préfixes attrape-tout (`/api/dofusdb`, `/api/og`, `/api/storage`…) :
 * une nouvelle route sous ces dossiers reste privée tant qu'elle n'est pas
 * déclarée ici (verrou `tests/unit/public-api-routes.test.ts`).
 *
 * Les familles `cron`, `webhooks` et `game-data/ingest` sont publiques par
 * conception (appels machine sans cookie) mais **chacune vérifie son propre
 * secret / sa signature dans la route** (verrou de test sur les familles).
 */

export type PublicApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface PublicApiRoute {
    method: PublicApiMethod;
    pattern: RegExp;
    note: string;
}

export const PUBLIC_API_ROUTES: readonly PublicApiRoute[] = [
    // Auth.js (matcher exclu, déclaré pour cohérence)
    { method: "GET", pattern: /^\/api\/auth(?:\/.*)?$/, note: "Auth.js — session/OAuth" },
    { method: "POST", pattern: /^\/api\/auth(?:\/.*)?$/, note: "Auth.js — callback/CSRF" },

    // Santé (matcher exclu ; limiteur IP dans chaque route)
    { method: "GET", pattern: /^\/api\/health\/?$/, note: "sonde de santé (cache 90 s)" },
    { method: "GET", pattern: /^\/api\/health\/live\/?$/, note: "liveness" },
    { method: "GET", pattern: /^\/api\/health\/maintenance\/?$/, note: "maintenance (rate-limit 120/min)" },

    // Données de jeu publiques (lecture seule, bornées dans la route)
    { method: "GET", pattern: /^\/api\/dofusdb\/search\/?$/, note: "recherche encyclopédie" },
    { method: "GET", pattern: /^\/api\/dofusdb\/items\/[^/]+\/?$/, note: "fiche objet" },
    { method: "GET", pattern: /^\/api\/dofusdb\/recipes\/[^/]+\/?$/, note: "recette" },
    { method: "GET", pattern: /^\/api\/dofusdb\/quests\/?$/, note: "recherche de quêtes (bornée)" },

    // Images publiques (Googlebot y accède pour le rendu des pages)
    { method: "GET", pattern: /^\/api\/assets-dofus\/[^/]+\/[^/]+\/?$/, note: "icônes de jeu (proxy auto-siphon)" },
    { method: "GET", pattern: /^\/api\/proxy-image\/?$/, note: "proxy d'images externes allowlistées" },
    { method: "GET", pattern: /^\/api\/storage\/.+$/, note: "fichiers publics + RBAC interne (storage)" },

    // Géométrie / cartes publiques
    { method: "GET", pattern: /^\/api\/worldmap\/location\/?$/, note: "géométrie des zones" },
    { method: "GET", pattern: /^\/api\/rush\/map-at\/?$/, note: "carte HD Rush par coordonnées" },
    { method: "GET", pattern: /^\/api\/dj\/minimap\/?$/, note: "capture de zone (embed Discord)" },
    { method: "GET", pattern: /^\/api\/og\/build\/[^/]+\/?$/, note: "image OG d'un build" },

    // Télémétrie publique bornée
    { method: "POST", pattern: /^\/api\/csp-report\/?$/, note: "rapports CSP (rate-limit IP)" },
    { method: "POST", pattern: /^\/api\/not-found-log\/?$/, note: "404 client (rate-limit IP 20/min)" },

    // Discord / webhooks signés
    { method: "POST", pattern: /^\/api\/discord\/interactions\/?$/, note: "interactions Discord (signature Ed25519)" },
    { method: "POST", pattern: /^\/api\/webhooks\/kofi\/?$/, note: "webhook Ko-fi (vérification dédiée)" },
    { method: "POST", pattern: /^\/api\/webhooks\/sentry\/?$/, note: "relais Sentry (signature)" },

    // Crons (secret `x-cron-secret` vérifié dans CHAQUE route — verrou de test)
    { method: "GET", pattern: /^\/api\/cron\/[^/]+\/?$/, note: "cron GET (verifyCronSecret)" },
    { method: "POST", pattern: /^\/api\/cron\/[^/]+\/?$/, note: "cron POST (verifyCronSecret)" },

    // Ingestion machine des snapshots client (secret dédié dans chaque route)
    { method: "POST", pattern: /^\/api\/game-data\/ingest\/snapshots\/?$/, note: "init snapshot" },
    { method: "PUT", pattern: /^\/api\/game-data\/ingest\/snapshots\/[^/]+\/datasets\/[^/]+\/?$/, note: "dataset gzippé" },
    { method: "PUT", pattern: /^\/api\/game-data\/ingest\/snapshots\/[^/]+\/changes\/?$/, note: "changes.ndjson.gz" },
    { method: "POST", pattern: /^\/api\/game-data\/ingest\/snapshots\/[^/]+\/complete\/?$/, note: "clôture snapshot" },
    { method: "POST", pattern: /^\/api\/game-data\/ingest\/audit\/?$/, note: "audit d'obsolescence" },

    // Notification externe God (matcher exclu ; secret CRON en temps constant)
    { method: "POST", pattern: /^\/api\/god\/notify\/?$/, note: "notify God (Bearer CRON_SECRET)" },
];

export function isPublicApiRoute(method: string, pathname: string): boolean {
    const upper = method.toUpperCase();
    // HEAD est une lecture (mêmes routes que GET, sans corps) — utile aux sondes/link previews.
    const effective = upper === "HEAD" ? "GET" : upper;
    return PUBLIC_API_ROUTES.some((route) => route.method === effective && route.pattern.test(pathname));
}

/**
 * Plafond IP du proxy par minute (filet de second rang, en mémoire bornée).
 * Les assets et le stockage gardent un plafond **haut mais non nul** : une page
 * riche charge beaucoup d'icônes, mais l'illimité n'existe plus.
 */
export function publicApiRateLimitPerMinute(pathname: string): number {
    if (pathname.startsWith("/api/discord/interactions")) return 30;
    if (pathname.startsWith("/api/dofusdb")) return 120;
    if (pathname.startsWith("/api/game-data/ingest/")) return 180;
    if (pathname.startsWith("/api/assets-dofus")) return 1200;
    if (pathname.startsWith("/api/storage")) return 1200;
    if (pathname.startsWith("/api/not-found-log")) return 120;
    return 60;
}
