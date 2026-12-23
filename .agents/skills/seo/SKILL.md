---
name: seo
description: Utiliser pour toute décision SEO/acquisition (Search Console, indexation, sitemap, robots.txt, titres/CTR, migration beta→prod, choix de contenu). Impose de mesurer avant de changer, de distinguer les propriétés beta.sigilos.fr et sigilos.fr, de refuser le cloaking/liens cachés, les pages minces en masse et toute ouverture de route non durcie ; mesure à 21–30 jours.
---
# SEO & acquisition — SigilOS

## Règle d'or : mesurer avant, prouver après

1. **La bonne propriété GSC** : `https://beta.sigilos.fr/` pour la bêta (seule propriété qui porte le trafic réel aujourd'hui) ; `https://sigilos.fr/` est la vitrine en `noindex, nofollow` (`X-Robots-Tag` Caddy, `/sitemap.xml` 404) — ses exports ne servent jamais à diagnostiquer la bêta. Ne jamais mélanger les deux.
2. **Pages d'abord, requêtes ensuite** : les requêtes GSC sont masquées à faible volume (constat 20/10/2026 : 1 000 requêtes = 33 clics / 7 565 impressions contre 293 clics / 21 800 impressions au niveau pages). Piloter par page, puis lire les requêtes visibles.
3. **Périodes** : 3 mois et 28 jours glissants ; GSC a ~2 jours de retard et les PR d'aujourd'hui ne sont pas dans les chiffres d'hier. Attendre **21–30 jours** et comparer à période équivalente. Annoter les patchs Dofus (3.7/3.8) et les déploiements.
4. **Exports GSC** : les télécharger dans un dossier de travail **non versionné** ; ne jamais committer ZIP/CSV GSC, tokens OAuth, captures de compte ou secrets dans ce dépôt public.

## Indexation — une seule source de vérité

- Une page **indexable** (200, canonical auto, absente de `noindex`) ↔ au `sitemap.xml` ↔ liée en `<a href>` depuis au moins un hub indexable.
- Une page **`noindex, follow`** ne doit **jamais** être liée en `<a href>` crawlable depuis un hub indexable : sinon Google la découvre, la classe « Exclue par noindex » et gaspille du crawl (constat 23/12/2026 : 2 780 pages bestiaire noindex, 3 326 liens vers noindex depuis `/bestiaire`).
- **Aucun lien caché** : pas de bloc `sr-only`/`aria-hidden`/`display:none` rempli de liens « pour les moteurs » = cloaking/liens cachés (spam Google). Même DOM et même UX pour l'utilisateur et pour Googlebot. Pour les fiches non indexables du hub bestiaire : bouton + navigation JS (pas de `<a href>`), même rendu pour tous.
- **Pas de pages minces en masse** (bestiaire/boss auto-générés sans contenu réel) ; le volume indexé grandit avec le contenu siphonné, jamais avec le catalogue.
- **Robots** : ne jamais bloquer CSS/JS (`/_next/` autorisé) ni les chemins statiques publics ; garder `/api/`, `/dashboard/`, `/espace-visiteur/`, `/god/`, `/overlay/`, etc. bloqués. Une exception ciblée (ex. `/api/assets-dofus/`) doit être **bornée, cache-first, rate-limitée et testée** ; jamais un `Allow: /api/` global.
- **Sitemap** : `lastmod` réel uniquement (jamais `new Date()` à chaque requête) ; Google ignore `priority` et `changefreq` — ne pas les présenter comme un levier.
- **Canonical** : dérivé de `getAppBaseUrl()` ; jamais de double indexation beta + prod. Bascule prod `sigilos.fr` : retirer le noindex vitrine, déployer l'app, **301 beta → prod**, changement d'adresse GSC, puis beta en noindex/staging.

## SERP & contenu

- Titres ≤ **60** caractères, descriptions ≤ **155** : utiliser `src/lib/seo.ts` (`composeSerpTitle`, `clampSerpDescription`, `buildAlmanaxTitle`), le nom cherché en tête, pas de double marque `… — SigilOS | SigilOS`.
- Viser les requêtes où le site a **déjà** des impressions et une position 5–10 (Almanax, créer une guilde, poids des runes, Élevage, boss ciblés) avant de publier de nouvelles pages.
- **JSON-LD** : `Article`/`BreadcrumbList`/`FAQPage`/`HowTo` uniquement sur du contenu **visible** et vrai (pas de balisage invisible). FAQ/HowTo ne sont pas un levier de clic magique.
- **E-E-A-T** : dates de mise à jour réelles, sources recoupées (Dofus 3.7/3.8), données originales et outils (calculateurs PWR/brisage), pas de promesses invérifiables.
- **llms.txt** : tenir la liste des guides/URLs à jour ; utile pour les agents/AI, pas un facteur de classement garanti.
- **Autorité** : les liens externes et la marque ne se remplacent pas par du technique ; toute campagne de netlinking vise le domaine final (`sigilos.fr`) ou prévoit la 301 beta → prod.

## Sécurité & qualité 2027 (non négociable)

Avant toute route/API touchée : checklist `route-securite` et `docs/agents/rules/01-server.md`.
- Auth/RBAC fail-closed, `guildId` résolu serveur, Zod borné, rate limit Redis/DB, `logger` sans secret ni snowflake/e-mail, pas de SQL brut/`eval`/secret en dur, CSP/nonce intacts.
- **Assets** : préférer des fichiers WebP statiques publics ; si un proxy d'images est public, borner type + id (longueur max), allowlist SSRF, `safeFetch` sans redirection, taille max, cache-first, rate limit sur les **cache-miss** distants, aucun SVG/HTML, pas de chemin disque absolu dans les logs.
- Ne jamais sacrifier la sécurité pour du cache/SEO (pas de retrait de nonce/CSP, pas d'ouverture d'auth, pas de contournement `--no-verify`).
- Pas de suppression/migration de données sans accord explicite (AGENTS §7) ; pas de nouveau schéma Prisma dans un lot SEO.
- Vérifier : `npm run test:run`, `npx tsc --noEmit`, `npm run lint`, `npm run security:audit`, `node scripts/check-media-metadata.mjs`, `reviewer` sur le diff, `git status --short` propre.

## Recette d'un lot SEO

1. Baseline GSC (pages, gabarits, top requêtes visibles, position, CTR) + `curl` live des pages clés.
2. Mesurer les anomalies (liens cachés, liens vers noindex, taille HTML, assets bloqués, titres hors bornes).
3. Corriger à la bonne étagère (`src/lib/seo.ts` > serveur > composant), une seule règle, avec test de non-régression.
4. Déployer **bêta uniquement** (jamais prod auto) ; vérifier `robots.txt`, `sitemap.xml`, pages clés et en-têtes réels.
5. Re-mesurer à **21–30 jours** ; consigner la mesure dans `docs/plans/SEO_REPRISE.md` (source unique SEO) et le bloc session.
