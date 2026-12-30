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
    /** Coût pondéré du quota distribué (défaut 1) : recherche = 5, image OG = 10… */
    cost?: number;
    /** Exige un ticket de passage public (cookie éphémère) ou une session, sinon quota bas. */
    passRequired?: boolean;
    /** Soumis au quota Redis coûté (minute + jour) et aux alertes God anti-abus. */
    distributedQuota?: boolean;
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
    // Lot B : quota Redis coûté + ticket de passage (sans ticket → 20 pts/min, soit 4 recherches).
    { method: "GET", pattern: /^\/api\/dofusdb\/search\/?$/, note: "recherche encyclopédie", cost: 5, passRequired: true, distributedQuota: true },
    { method: "GET", pattern: /^\/api\/dofusdb\/items\/[^/]+\/?$/, note: "fiche objet", cost: 2, passRequired: true, distributedQuota: true },
    { method: "GET", pattern: /^\/api\/dofusdb\/recipes\/[^/]+\/?$/, note: "recette", cost: 2, passRequired: true, distributedQuota: true },
    { method: "GET", pattern: /^\/api\/dofusdb\/quests\/?$/, note: "recherche de quêtes (bornée)", cost: 3, passRequired: true, distributedQuota: true },

    // Images publiques (Googlebot y accède pour le rendu des pages)
    { method: "GET", pattern: /^\/api\/assets-dofus\/[^/]+\/[^/]+\/?$/, note: "icônes de jeu (proxy auto-siphon)" },
    // Coût 2 (60 pts/min → 30 images/min/IP), sans ticket : les embeds Discord de la galerie
    // (`resolveDiscordImage`) sont récupérés par les serveurs Discord sans cookie.
    { method: "GET", pattern: /^\/api\/proxy-image\/?$/, note: "proxy d'images externes allowlistées", cost: 2, distributedQuota: true },
    { method: "GET", pattern: /^\/api\/storage\/.+$/, note: "fichiers publics + RBAC interne (storage)" },

    // Géométrie / cartes publiques
    { method: "GET", pattern: /^\/api\/worldmap\/location\/?$/, note: "géométrie des zones", cost: 1, passRequired: true, distributedQuota: true },
    // Tuile HD d'un round Sigil-Guesser public : le jeton opaque (AES-GCM, TTL 5 min)
    // est la seule clé d'accès ; sans cette entrée, le proxy renvoie 401 à un visiteur
    // anonyme et l'image du round reste cassée. Pas de ticket de passage requis : une
    // image doit charger même si le cookie éphémère a expiré entre deux manches.
    { method: "GET", pattern: /^\/api\/games\/geoguesser\/round\/[A-Za-z0-9._-]{1,512}\/?$/, note: "tuile HD scellée d'un round Sigil-Guesser", cost: 1, distributedQuota: true },
    { method: "GET", pattern: /^\/api\/rush\/map-at\/?$/, note: "carte HD Rush par coordonnées", cost: 1, passRequired: true, distributedQuota: true },
    // Images d'embed Discord : pas de ticket possible (appel serveur), quota coûté par IP.
    { method: "GET", pattern: /^\/api\/dj\/minimap\/?$/, note: "capture de zone (embed Discord)", cost: 10, distributedQuota: true },
    { method: "GET", pattern: /^\/api\/og\/build\/[^/]+\/?$/, note: "image OG d'un build", cost: 10, distributedQuota: true },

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
    // Pack d'icônes client F7 (même secret machine dédié)
    { method: "POST", pattern: /^\/api\/game-data\/ingest\/icons\/?$/, note: "init pack d'icônes client" },
    { method: "PUT", pattern: /^\/api\/game-data\/ingest\/icons\/[a-f0-9]{64}\/chunks\/\d+\/?$/, note: "chunk pack d'icônes" },
    { method: "POST", pattern: /^\/api\/game-data\/ingest\/icons\/[a-f0-9]{64}\/complete\/?$/, note: "clôture pack d'icônes" },

    // Notification externe God (matcher exclu ; secret CRON en temps constant)
    { method: "POST", pattern: /^\/api\/god\/notify\/?$/, note: "notify God (Bearer CRON_SECRET)" },
];

export function findPublicApiRoute(method: string, pathname: string): PublicApiRoute | null {
    const upper = method.toUpperCase();
    // HEAD est une lecture (mêmes routes que GET, sans corps) — utile aux sondes/link previews.
    const effective = upper === "HEAD" ? "GET" : upper;
    return PUBLIC_API_ROUTES.find((route) => route.method === effective && route.pattern.test(pathname)) ?? null;
}

export function isPublicApiRoute(method: string, pathname: string): boolean {
    return findPublicApiRoute(method, pathname) !== null;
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
    // Images d'embed Discord : IP serveur partagées (plusieurs embeds en parallèle),
    // coût 10 → 18 images/min/IP au lieu de 6.
    if (pathname.startsWith("/api/og") || pathname.startsWith("/api/dj/minimap")) return 180;
    return 60;
}
