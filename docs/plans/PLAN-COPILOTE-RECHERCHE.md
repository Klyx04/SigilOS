# Plan — Copilote de recherche Sigil (Ctrl+K conversationnel)

> Statut : **en cours** — vagues 0 à 4 livrées (contrat, socle + UI, 22 outils, correctif bêta, index
> statique navigateur, charge/durcissement) ; reste le contrôle bêta et la vague 5 optionnelle.
> Périmètre : dashboard de la guilde courante + données de jeu partagées.
> Exclus structurellement : God, VPS, secrets, logs internes, autres guildes.

## 1. Principe

Un « RAG d'outils » local et déterministe, sans LLM libre et sans nouvelle infra :

1. **Routeur d'intention** (pur, `src/lib/search/`) : normalisation FR, lexique Dofus, tolérance aux fautes,
   filtres structurés (élément, classe, niveau, auteur, période, cible), multi-intentions.
2. **Registre d'outils typés** (`src/server/search/tools/*`) : chaque domaine déclare `canRun(ctx)` (permission
   + module, fail-closed), une requête Prisma ciblée ou une source statique, un plafond de cartes et un
   mapping vers `CopilotCard`. God/VPS/PlatformConfig sont absents du registre (test dédié).
3. **Exécution bornée** : 4 domaines max, `Promise.allSettled`, timeout `COPILOT_LIMITS.toolTimeoutMs`,
   8 cartes par domaine, 20 au total, fusion par rangs (RRF), statut par source (`ok`/`empty`/`timeout`/`error`).
4. **Réponse templatée + cartes sourcées** : une phrase courte construite depuis les preuves, des cartes
   (2 à 4 faits clés, icône Dofus, bouton « Ouvrir » vers la page réelle), la ligne « Sources », 0–3 suggestions.
   Aucun texte libre inventé, aucune page entière recopiée dans le chat.
5. **Zéro stockage serveur du chat** : le fil vit dans la mémoire de la page (React). Aucune requête
   journalisée, aucun cache de résultats privés, aucun historique en base. Seul compteur : quota anti-abus
   par utilisateur + guilde (sans le texte de recherche).

## 2. Contrat partagé (vague 0)

- `src/lib/search/contract.ts` : types, bornes (`COPILOT_LIMITS`), domaines (`COPILOT_DOMAINS`),
  `CopilotCard`, `CopilotResponse`, schéma Zod de requête, endpoint `COPILOT_ENDPOINT`.
- `src/server/search/tool.ts` : `CopilotScope`, `CopilotTool`, `CopilotToolInput/Output`, garde `filterAuthorizedTools`.
- Route : `POST /api/search/copilot` — corps `{ query, guildId }`, session obligatoire,
  `getUserContext(guildId)` (jamais un `guildId` issu du texte), Zod borné, quota par utilisateur + guilde,
  réponse `CopilotResponse` ou `{ error: CopilotErrorCode }` (HTTP 400 / 401 / 403 / 429 / 500).

## 3. Catalogue d'intentions et sources

| Domaine (`SearchDomainId`) | Exemples | Source réelle | Garde |
|---|---|---|---|
| `pages` | « où est la galerie de stuff » | registre unique des routes du dashboard | permission de la page |
| `members` | « les membres du staff », « qui est le doyen », « Iop 200 » | `UserProfile` + rôles/droits admin | `canViewRoster` |
| `guildRules` | « le règlement de guilde » | règlement HTML dans `GuildConfig` / page `guild-hub/reglement` | membre de la guilde |
| `crafts` | « qui peut me craft cet objet légendaire » | `LegendaryItem` (`jobRequired`, `crafters`) + `ServiceListing` CRAFT | `canViewServices` |
| `services` | « qui propose quel service », « le Ciré Momoré est proposé ? » | `ServiceListing` (`title`, `description`, `dofusItemName`, `questName`, `dungeonName`) | `canViewServices` |
| `loans` | « qui prête tel objet » | `GuildLoan` | `canViewServices` |
| `builds` | « stuff eau 200 Iop », « stuff air de Wylan » | `GalleryBuild` (`tags`, `classId`, `previewData`) | `canViewStuffGallery` |
| `events` | « events en cours ou prévus », « ce week-end » | `GuildEvent` + `EventParticipant` | `canViewCalendar` |
| `missions` | « la mission de la semaine » | `Mission` (`weekNumber`, `year`) + `Submission` | `canViewMissions` |
| `polls` | « les sondages en cours » | `Poll`, `PollOption`, `PollVote`, `ScheduledPoll` | `canViewPolls` |
| `minigames` | « les mini-jeux disponibles » | `MiniGameStatus` + scores | `canViewMiniGames` |
| `dofusProgress` | « qui a fait quel Dofus » | `PlayerDofusProgress` | `canViewQuests` / `canViewRoster` |
| `rushProgress` | « où en est X sur le Sylvestre » | `PlayerGuideProgress`, `PlayerGuideDungeonState`, `GuideMilestone` | `canViewQuests` / `canViewRoster` |
| `dungeons` | « DJ / quête en cours » | `UserDungeonProgress`, `DjSearchPost`, `PlayerDofusQuestProgress`, `GameQuest` | `canViewQuests` |
| `achievements` | « qui a quel succès sur ce mob anomalie » | `UserDungeonAchievement`, `DungeonAchievement`, `Dungeon.isAnomalyBoss` | `canViewSucces` |
| `docs` | « le guide des commandes », « documentation » | `OFFICIAL_DOCS` (40) + `DocPage` (publié, niveau d'accès) | `canViewDocs` + niveau |
| `gameData` | « c'est quoi cet item », « ce monstre », « cette zone » | `GameItem`, `GameItemSet`, `Monster`, `MonsterStat`, `Zone`, `Bounty`, `Dungeon`, `DofusItem` | `canViewEncyclopedie` / `canViewQuests` |
| `almanax` | « l'almanax du 3 janvier » | action existante `almanax-actions.ts` (API dofusdu.be, dates bornées) | `canViewResources` |
| `resources` | « les ressources utiles » | `ResourceCategory`, `ResourceLink` | `canViewResources` |
| `commands` | « la commande /travel » | catalogue `CommandsVisualGuide` + `GuildSlashCommandPermission` | `canViewCommands` |
| `changelog` | « les nouveautés » | `ChangelogEntry` | membre |
| `tracker` | « mes signalements » | tracker de la guilde | membre |

## 4. Vagues

- **Vague 0 — contrat** (`feat/copilot-contrat`) : types, bornes, doc de plan, tests du contrat.
- **Vague 1 — socle + UI** (`feat/copilot-socle`, `feat/copilot-ui` → une PR « socle ») :
  routeur, exécuteur borné, route API, outils `pages` + `members`, chat Ctrl+K (fil question/réponse,
  cartes, sources, suggestions, clavier, DA Gouache, responsive 390/768/1024/1440).
- **Vague 2a — outils guilde** : `services`, `crafts`, `loans`, `events`, `missions`, `polls`, `minigames`,
  `dofusProgress`, `rushProgress`, `dungeons`, `achievements`, `guildRules`, `changelog`, `tracker`.
- **Vague 2b — builds structurés** : filtres élément / classe / niveau / auteur sur `GalleryBuild`,
  tolérance aux fautes sur les noms de classes et d'éléments, réponse « N builds trouvés ».
- **Vague 2c — jeu & contenus** : `gameData`, `docs`, `resources`, `commands`, `almanax`.
- **Vague 3 — index statique client (livrée)** : shards JSON versionnés (`public/search-index/`, générés par
  `scripts/build-search-index.ts` en `predev`/`prebuild`, gitignorés) — commandes non staff, donjons, zones,
  Dofus, familles/monstres, défis, 1 976 quêtes, guides `PUBLIC` uniquement ; chargement navigateur
  (Cache Storage), recherche locale instantanée filtrée par flags `canView*`, `href` internes `{guildId}` ;
  les guides `MEMBER`/`ADMIN` et toutes les données de guilde restent côté serveur (RBAC).
  (Détail initial conservé ci-dessous.) MiniSearch shardé (pages, docs, données de jeu) généré au build,
  cache navigateur versionné, latence quasi nulle et VPS épargné.
- **Vague 4 — durcissement & charge (livrée)** : mutualisation des recherches identiques simultanées
  (`coalesce.ts`, clé publique ou `userId+guildId+requête+flags`), cache mémoire court limité à `gameData`
  et `almanax` (`public-cache.ts`, clé requête normalisée + guilde + permissions + date, jamais de réponse
  dégradée), métriques anonymes par domaine (`metrics.ts`, jamais de texte de requête ni d'identifiant),
  tests de concurrence/budget (`search-wave4.test.ts`). (Détail initial conservé ci-dessous.) quotas, coalescing, tests adversariaux, budget de requêtes, observabilité
  anonyme par domaine.
- **Vague 5 (option, sur mesure)** : embeddings on-device (Transformers.js WebGPU/WASM), opt-in, docs + jeu
  uniquement, repli lexical automatique.

## 5. Invariants sécurité

- `guildId` et permissions viennent de `getUserContext(guildId)` côté serveur, jamais du texte.
- Tool `canRun` fail-closed (exception = refus) ; module désactivé = outil invisible.
- Aucun import God/VPS/PlatformConfig dans `src/server/search/**` (test de frontière dédié).
- Zod borné sur la requête (longueur, caractères de contrôle, enum), aucune URL fournie n'est fetchée,
  aucun SQL brut, aucune générique de type `SQL`/`eval`.
- Erreurs génériques (`CopilotErrorCode`), logs sans texte de requête ni snowflake/e-mail.
- Quota via `rateLimit()` existant (`copilot:<userId>:<guildId>`), réponse 429 propre + UI dégradée locale.
- Cartes : `href` interne uniquement (`/dashboard/...`, `/docs/...`), jamais d'URL externe.

## 6. Tests attendus

- `tests/unit/search-contract.test.ts` : bornes, domaines exclus, schéma Zod.
- Routeur : corpus de phrases FR (dont fautes de frappe, accents, élisions, multi-intentions) → domaines + filtres.
- Exécuteur : timeout, budget de domaines, plafonds, statuts de sources, aucun appel à un outil non autorisé.
- Route API : non authentifié → 401, non membre → 403, `guildId` d'une autre guilde → 403, requête invalide → 400,
  quota dépassé → 429, réponse conforme au contrat.
- Outils : chaque outil renvoie `[]` sans permission ou module off, filtre par `guildId`, ne fuit aucun champ sensible.
- UI : états vide / chargement / erreur / quota, navigation clavier, focus, `aria-live`, responsive.

## 7. Harnais

Toute évolution du copilote (Ctrl+K, recherche globale) suit le skill **`.agents/skills/copilote-recherche/`** :
contrat d'abord, checklist outil/routeur, invariants fail-closed, vérification Prisma régénérée, tests
ciblés puis suite complète, PR via `lot-pr`, bêta via `vps-ops`.

Leçons du premier bug bêta (requête « des dj planifié cette semaine ? des krala? ») intégrées au skill :

- vérifier les sélecteurs Prisma contre `prisma/schema.prisma` et **régénérer le client** avant `tsc`
  (les tests mockés ne valident pas les noms de champs) ;
- extraire une **cible générique** pour events/donjons, jamais une règle adossée à un seul exemple ;
- associer les **périodes** (« planifié », « cette semaine »…) au domaine `events` ;
- prévoir un **repli flou borné** quand un filtre `contains` ne suffit pas (« krala » → « Kralamoure »).
