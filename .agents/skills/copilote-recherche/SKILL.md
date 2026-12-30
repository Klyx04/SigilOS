---
name: copilote-recherche
description: Utiliser pour toute évolution du copilote de recherche (Ctrl+K, recherche globale) — src/lib/search/**, src/server/search/**, src/app/api/search/copilot/**, src/components/search/**, command-menu.tsx, contrat, routeur d'intention, outils, exécuteur et tests copilote. Impose la checklist outil et routeur, la sécurité fail-closed, la vérification Prisma réelle et la mesure avant correction.
---
# Copilote de recherche Sigil (Ctrl+K conversationnel)

RAG d'outils **déterministe**, sans LLM libre ni nouvelle infra. Toute nouveauté ou modification suit cette
procédure, sans exception.

## 1. Sources de vérité et carte des fichiers

| Rôle | Fichier |
|---|---|
| Contrat partagé (types, bornes `COPILOT_LIMITS`, 22 domaines, Zod, endpoint) | `src/lib/search/contract.ts` |
| Plan et vagues | `docs/plans/PLAN-COPILOTE-RECHERCHE.md` |
| Routeur d'intention pur (normalisation FR, lexique, dates, cible) | `src/lib/search/intent.ts`, `normalize.ts`, `build-filters.ts` |
| Registre des pages dashboard | `src/lib/search/page-registry.ts` |
| Client UI (fetch, états) | `src/lib/search/copilot-client.ts` |
| Contrat d'outil (`CopilotScope`, `canRun`, garde `filterAuthorizedTools`) | `src/server/search/tool.ts` |
| Registre des 22 outils | `src/server/search/registry.ts` |
| Outils par domaine + helpers communs | `src/server/search/tools/*.ts` (`_helpers.ts`) |
| Exécuteur borné (RRF, timeout, plafonds, statuts, assainissement) | `src/server/search/execute.ts` |
| Route `POST /api/search/copilot` | `src/app/api/search/copilot/route.ts` |
| Index statique navigateur (vague 3) : logique pure, client, générateur | `src/lib/search/static-index.ts`, `static-index-client.ts`, `scripts/build-search-index.ts` (sortie `public/search-index/`, ignorée par git) |
| Charge (vague 4) : mutualisation, cache public court, métriques anonymes | `src/server/search/coalesce.ts`, `public-cache.ts`, `metrics.ts` |
| UI conversationnelle Ctrl+K | `src/components/search/**`, `src/components/layout/command-menu.tsx` |
| Tests du copilote | `tests/unit/search-*.test.ts` |

## 2. Checklist systématique (toute nouveauté / modification)

### 2.1 Contrat d'abord
- Toute évolution de type, borne ou domaine commence dans `src/lib/search/contract.ts`, **avant** ses
  consommateurs (outils, UI, tests), et se couvre dans `tests/unit/search-contract.test.ts`.
- Ne jamais ajouter un domaine hors périmètre guilde (voir §3). Les bornes (`maxDomainsPerQuery: 4`,
  `perDomainCards: 8`, `maxCards: 20`, `toolTimeoutMs: 450`, `factsMax: 4`, `maxQueryLength: 120`)
  ne se relâchent pas sans mesure.

### 2.2 Nouvel outil / modification d'un outil
- [ ] Domaine déclaré dans `COPILOT_DOMAINS` + type de carte adapté.
- [ ] `canRun(ctx)` **fail-closed** : permission ET module activé ; toute exception = refus.
- [ ] Scope `guildId` **résolu côté serveur** (`getUserContext(guildId)`), jamais depuis le texte.
- [ ] Si le modèle stocke l'**id interne** de `GuildConfig` (et non le snowflake Discord), résoudre et
      filtrer sur cet id.
- [ ] Profils limités aux entrées **`ACTIVE`** quand le statut existe.
- [ ] Requête Prisma ciblée : `select` minimal, `take` borné, aucun champ sensible (snowflake, e-mail,
      token) dans les cartes.
- [ ] `href` **strictement interne** (`/dashboard/...`, `/docs/...`), jamais d'URL externe.
- [ ] Texte assaini (titre, sous-titre, faits), **faits ≤ 4**, jamais de HTML ni de page recopiée.
- [ ] Outil enregistré dans `src/server/search/registry.ts` (un outil = un domaine).
- [ ] Tests : golden de résultats, permission/module off → `[]`, isolation `guildId`, plafonds (`take` /
      `limit`), champs sensibles absents, et `tests/unit/search-boundary.test.ts` +
      `tests/unit/search-registry.test.ts` verts.

### 2.3 Évolution du routeur d'intention
- [ ] Lexique + **pluriels, accents, élisions et fautes simples** (normalisation partagée).
- [ ] **Multi-intentions ≤ 4** domaines, ordonnés par score, sans doublon.
- [ ] **Périodes et dates** calculées avec `now` injecté (Europe/Paris) : aujourd'hui, demain, semaine,
      week-end, en cours, prévu, passé, date française `AAAA-MM-JJ`.
- [ ] **Extraction de cible générique** pour events, donjons, services, builds, etc. — jamais une règle
      adossée à un seul exemple ou à un mot de la phrase d'un utilisateur.
- [ ] Corpus **golden de formulations humaines variées** : tu/vous, abréviations (DJ…), accents, fautes,
      synonymes Dofus, questions naturelles ; déterminisme à `now` fixe.
- [ ] Ne pas casser les golden existants ni le repli « domaines larges à confiance basse ».

### 2.4 Sélecteurs Prisma — vérification obligatoire
- [ ] Vérifier **chaque nom de champ** contre `prisma/schema.prisma` (ex. `maxMembers`, pas
      `maxParticipants`).
- [ ] **Régénérer le client avant `tsc`** : `npx prisma generate` (si le `.bin` est absent :
      `node node_modules/prisma/build/index.js generate`).
- [ ] **Les tests mockés ne valident pas les noms de champs Prisma** : un champ inexistant passe `tsc`
      sur un client périmé et échoue seulement en runtime bêta.
- [ ] Toute migration ou changement de schéma : arrêt et accord explicite (skill `prisma-change`).

### 2.5 Index statique & charge (vagues 3–4)
- [ ] L'index statique ne contient **que du public** : commandes non `staffOnly`, données de jeu du
      dépôt, guides `PUBLIC` uniquement. Jamais de guides `MEMBER`/`ADMIN` ni de données de guilde dans
      un fichier sous `public/` (accessible sans session).
- [ ] Générateur : `npm run search-index:build` (lancé par `predev` et `prebuild`) ; sortie
      `public/search-index/` **gitignorée**, shards versionnés par hash + `manifest.json`.
- [ ] Côté client : entrées revalidées (`sanitizeStaticEntry`), permission inconnue = **entrée rejetée
      (fail-closed)**, `href` interne uniquement (`{guildId}` remplacé côté navigateur), filtre par
      flags `canView*`, aucune requête utilisateur stockée.
- [ ] Cache serveur : **seulement** `gameData` et `almanax` (`public-cache.ts`), clé = requête
      normalisée + guilde + signature de permissions + date (almanax), TTL 5 min, jamais de réponse
      `degraded` ; toute autre intention (membres, events, services…) n'est jamais mise en cache.
- [ ] Mutualisation : clé publique = clé de cache ; clé privée = `userId` + `guildId` + requête
      normalisée + signature des flags ; retirée dès la fin (pas de cache privé).
- [ ] Métriques (`metrics.ts`) : compteurs par domaine uniquement (ok/empty/timeout/error, durées),
      **jamais** de texte de requête, d'utilisateur, de guilde ni de secret.
- [ ] Tester : `search-static-index`, `search-static-index-client`, `search-wave4`, `search-route`
      (cache public oui / privé non), `search-boundary`.

## 3. Invariants sécurité — non négociables

- `getUserContext(guildId)` sur la route et **flags `canView*` fail-closed** dans `canRun`.
- **Aucun** `isSuperAdmin` / `isGod` / `super-admin-actions` dans `src/server/search/**`.
- Jamais God, VPS, `PlatformConfig`, secrets/logs internes, autres guildes, ni profils publics ou
  visiteurs (`PublicProfile`, `PublicRushProgress`, `PublicProfession`, `PublicDungeonAchievement`,
  `PublicBountyCompletion`…).
- Staff et rôles réservés aux seuls flags `isAdmin` / `canManageMembers` / `canManageRBAC`.
- Documents de niveau `ADMIN` exclus sans `canViewAdminDocs`.
- Commandes `staffOnly` exclues du domaine `commands`.
- Tickets du tracker : exposés par `publicRef` uniquement, jamais par id interne ou auteur sensible.
- Aucun `$queryRaw` / `$executeRaw` / `eval` / `new Function` / `fetch` / `dangerouslySetInnerHTML`
  dans `src/server/search/**` (frontière testée).
- **Quota consommé avant `getUserContext`** (`rateLimit()` par `userId` + `guildId`, `429` + `Retry-After`).
- **Aucun texte de requête dans les logs** (ni snowflake/e-mail) ; erreurs génériques `CopilotErrorCode`.
- **Aucun stockage serveur du chat** : le fil vit dans la mémoire React de la page ; seul le compteur de
  quota existe côté serveur.
- **Aucun `href` externe** ; `isSafeInternalHref` + `sanitizeCard` de l'exécuteur restent la dernière
  barrière.

## 4. UI (Ctrl+K)

- Fil conversationnel **en mémoire React**, jamais persisté côté serveur ; état dégradé local propre
  (quota 429, timeout, erreur, source `empty`).
- DA **Gouache Wakfu** (`sigilos-da-wakfu`) et responsive **390 / 768 / 1 024 / 1 440** clair/sombre
  (skill `responsive`), aucune largeur fixe qui déborde.
- Accessibilité : `role="log"`, `aria-live`, `aria-busy`, navigation clavier complète, Échap, retour du
  focus, cibles cliquables suffisantes.
- Cartes : titre, faits courts, `href` interne, icône locale existante ; phrase templatée jamais inventée.

## 5. Méthode quand « ça ne marche pas »

1. **Mesurer d'abord** : reprendre la **phrase exacte**, appeler `parseSearchIntent` avec un `now` fixe,
   exécuter l'outil concerné avec le vrai `intent` et un `scope` de test ; lire la réponse `sources`
   (`empty` vs `error` vs `timeout`) et les logs bêta **en lecture seule** via le skill `vps-ops`.
2. Établir la **cause racine** (routeur ? outil ? champ Prisma ? garde ?).
3. Corriger la **classe de cas**, pas l'exemple cité : les exemples du user sont des exemples, jamais la
   limite.
4. Ajouter le **test de non-régression** dans le corpus golden ou l'outil, puis vérifier la suite ciblée.

### Leçon du premier bug bêta (à ne pas reproduire)

Requête « des dj planifié cette semaine ? des krala? » en échec pour **3 causes cumulées** :

1. **Routeur** : « planifié / cette semaine » non associé au domaine `events`, aucune cible générique
   extraite (« krala ») pour events/donjons.
2. **Outil `events`** : filtre cible en SQL `contains` sans **repli flou borné** → « krala » ne trouvait
   pas « Kralamoure ».
3. **Outil `dungeons`** : champ Prisma inexistant (`maxParticipants` au lieu de `maxMembers`) → erreur
   runtime invisible au `tsc` (client généré périmé + tests mockant Prisma).

Règle : toute cible libre doit avoir un repli borné (normalisation + rapprochement partiel/flou plafonné),
et tout sélecteur Prisma se vérifie contre le **schéma réel** avec un client **régénéré**.

## 6. Validation et livraison

- Tests ciblés : `npx vitest run tests/unit/search-intent.test.ts tests/unit/search-boundary.test.ts
  tests/unit/search-registry.test.ts tests/unit/search-execute.test.ts tests/unit/search-route.test.ts
  tests/unit/search-static-index.test.ts tests/unit/search-static-index-client.test.ts
  tests/unit/search-wave4.test.ts`
  + les `search-tools-*.test.ts` et `search-contract` / `search-build-filters` touchés.
- `npx tsc --noEmit` (après génération Prisma) et `npm run lint`.
- Suite complète `npm run test:run` ; noter les échecs d'environnement pré-existants (`sharp` win32).
- PR vers `dev` via le skill `lot-pr` ; merge après CI verte.
- Docs mises à jour là où elles vivent : `docs/plans/PLAN-COPILOTE-RECHERCHE.md`, `docs/ROADMAP.md`
  (rang 80 `copilote-recherche`) et `docs/agents/activeContext.md` (bloc en haut, rotation 6).
- Déploiement bêta via le skill `vps-ops` après CI verte.

## 7. Hors périmètre

- Pas de LLM libre, pas de base vectorielle, pas de nouvel infra/service.
- Embeddings **on-device** seulement en option mesurée (vague 5), jamais imposés.
- Aucune migration sans accord explicite (skill `prisma-change`).
