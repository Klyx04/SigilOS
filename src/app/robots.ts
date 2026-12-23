import { MetadataRoute } from 'next'

import { getAppBaseUrl } from '@/lib/utils'

export default function robots(): MetadataRoute.Robots {
    const baseUrl = getAppBaseUrl()
    // La beta (https://beta.sigilos.fr) sert actuellement de prod réelle
    // (guide publié, sitemap soumis, objectif d'indexation).
    // Elle doit donc être indexable comme sigilos.fr, avec les mêmes zones privées
    // bloquées. Seuls les environnements locaux/staging non dédiés restent en full-block.
    const isIndexable = baseUrl === 'https://sigilos.fr' || baseUrl === 'https://beta.sigilos.fr'

    return {
        rules: {
            userAgent: '*',
            // `/bestiaire` est **crawlable** volontairement : ses fiches portent un `noindex, follow`
            // **par page** (seules les fiches siphonnées sont indexables, cf. `normal-monster-scope`).
            // Un `Disallow` ici empêcherait Google de *lire* ce noindex et figerait les URL dans l'index.
            // `/api/assets-dofus/` : seules les images publiques du jeu (allowlist de types, id borné,
            // cache-miss rate-limité). Le reste de `/api/` reste bloqué par la règle plus générale.
            allow: isIndexable ? ['/', '/almanax', '/guilds', '/guides', '/boss', '/bestiaire', '/legal/', '/status', '/llms.txt', '/api/assets-dofus/'] : [],
            disallow: isIndexable
                // `/_next/` n'est PLUS bloqué : Googlebot doit pouvoir charger CSS/JS pour rendre
                // les pages (et la GSC remontait des ressources bloquées). Aucun secret n'y vit.
                ? ['/dashboard/', '/espace-visiteur/', '/api/', '/god/', '/mng-', '/docs/', '/onboarding/', '/auth/', '/overlay/'] // Hide sensitive, internal, auth-gated, and overlay routes
                : '/', // Full block for search engines on non-prod
        },
        sitemap: `${baseUrl}/sitemap.xml`,
    }
}
