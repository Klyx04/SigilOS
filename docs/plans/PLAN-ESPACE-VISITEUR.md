---
description: Espace visiteur — compte Discord public, profil perso, progression de rush en base, Progression Communautaire par serveur, Succès Donjons entre visiteurs, modération God ; décisions du 02/11/2026 révisées le 06/11/2026
---

# 👤 Espace visiteur — compte public, profils, annuaire par serveur

> **Rôle unique.** Ce fichier porte le **quoi** et les **décisions** de tout ce qui concerne un
> utilisateur **sans guilde** (le « visiteur ») : qui peut entrer, où vit son profil, où vit sa
> progression, qui voit qui, ce que le God peut faire, et ce que le RGPD impose.
>
> Il **ne duplique pas** : l'ordre d'exécution vit dans `docs/ROADMAP.md` ; l'état du module Rush dans
> `docs/plans/MODULE-RUSH-SYLVESTRE.md` ; la route d'alignement dans
> `docs/plans/ARCHITECTURE-ALIGNEMENT-RUSH-SYLVESTRE.md`.
>
> **Dernière MAJ : 16/11/2026** — **tour guidé public livré** (profil visiteurs une seule fois + guide Rush connecté/anonyme, rejouables) · V1c livré (écrans, DTO étanche, `touchLastSeen`, migration unique) · **porte d'entrée (D-V13)** · **coque publique (D-V14)** · **succès (V1i)** · **V2f F8→F17a** · **Ocre public ISO** (09/11) · **hub Communauté SigilOS + succès en commun** (11/11) · **chantier 2 : échanges Metamob** (11/11) · **V5 bis fiche visiteur** (16/11).

## 1. Décisions verrouillées

### 1.0 Socle (02/11/2026, V1a/V1b)

| # | Décision | Conséquence |
|---|---|---|
| **D-V1** | **Tables dédiées** : `PublicProfile` + `PublicRushProgress` + `PublicProfession` + `PublicDungeonAchievement` | isolation **structurelle** : un visiteur ne peut pas atteindre une guilde, et inversement. Suppression RGPD = cascade depuis `User` |
| **D-V2** | **Un seul `User`** porte les deux vies (guildé **et** visiteur) | un guildé garde son profil de guilde **et** un profil visiteur ; l'écran les présente ensemble, sans second compte |
| **D-V3** | Un visiteur **ne voit jamais le roster d'une guilde** | ce chantier n'ouvre **aucune** lecture inter-guilde |
| **D-V4** | Visibilité = **consentement individuel**, opt-in, révocable — **`PublicProfile.showOnDirectory`** (défaut `false`) ; présence temps réel = **`PublicProfile.showPresence`** (défaut `false`), consentement **distinct** (D9) | on publie des **volontaires**, jamais une guilde ; le tag `Guilde` n'affiche le **nom** que si la guilde est déjà publique (`GuildConfig.presentationEnabled`). ⚠️ **`User.rushServerVisible` n'existe pas** : c'était le nom pré-V1a, corrigé ici |
| **D-V5** | Rétention **365 jours** sans connexion (`User.lastSeenAt`) pour **tous** les comptes orphelins, purge par le cron `account-retention` existant | décision du **06/11/2026** (remplace « 12 mois visiteurs seulement » et « 90 j ») : une seule durée, aucun cas particulier |

### 1.1 Implémentation V1c (06/11/2026)

| # | Décision | Conséquence |
|---|---|---|
| **D-V6** | **Route `/espace-visiteur/<segment>`** — `general`, `mules`, `presentation`, `succes`, `metiers`, `reglages` | un onglet = **un segment d'URL** (deep-link, retour arrière, `loading.tsx`/`error.tsx` par segment), jamais un état client. Garde dans **chaque page ET chaque action** |
| **D-V7** | **Aucun logo de guilde** : seul le **nom déclaratif** existe (`declaredGuildName`) | `declaredGuildLogoUrl` est **retirée par migration** (colonne vide par construction : aucun writer). Pas d'upload, pas d'URL d'image, pas de modération d'image |
| **D-V8** | **Pas de « progression commune » agrégée** dans l'annuaire | la statistique vit dans le **panneau « Progression Communautaire »** : reproduction du panneau interne par Dofus (nom, % par Dofus, détail **par bloc**, quête en cours par membre) + **donjons requis** (« qui l'a coché », « à faire ») via `PublicRushProgress.dungeonChecks` |
| **D-V9** | Onglet **Succès Donjons** de l'espace visiteur : **boss + titans + avis uniquement**, pas le reste | vue « qui a quoi **entre visiteurs du même serveur** », filtres et recherche, alimentée par `PublicDungeonAchievement` + profils consentants |
| **D-V9 révisé (16/11/2026)** | **Avis de recherche cochables** : `PublicBountyCompletion` / `UserBountyCompletion` (profil, avis, personnage) ; la fiche boss publique reste en lecture seule | un avis se coche dans `/espace-visiteur/succes` et dans Mes Succès interne, **par personnage** ; les vues « succès en commun » montrent fait / cherchent encore ; défaut `PRINCIPAL`, aucune donnée réinitialisée |
| **D-V9 bis (16/11/2026)** | **Fiche visiteur complète** (V5 bis, décision user) : la fiche `/visiteurs/[id]` expose les **mules**, les **activités**, les **listes** de succès de donjons et d'avis (plafonnées à 200/120, totaux `_count`), le pseudo **Metamob vérifié** et la progression **Rush** uniquement si `showRushProgress` | la **liste** `/visiteurs` garde sa liste blanche stricte (pas de mule, pas de Metamob) ; la fiche reste privée (`showOnDirectory` global, `noindex`) ; les listes sont **filtrées/paginées** côté client (recherche, personnage, donjon/zone, niveau) ; la clé Metamob et `userId` ne sortent jamais ; aucune migration |
| **D-V10** | Suppression depuis l'espace visiteur = **vie publique seulement** si le `User` a aussi un `UserProfile` ACTIVE | refus explicite avec la marche à suivre ; jamais de suppression qui emporterait l'historique de guilde. Sans vie de guilde : suppression dure, **sans archivage** |
| **D-V11** | **`touchLastSeen()` dans la garde visiteur** (`requirePublicAccount`) | sans ça, un visiteur n'est **jamais** marqué « vu » (seul `getUserContext` l'écrit) ⇒ il serait purgé à l'échéance malgré des visites quotidiennes. **Obligatoire avant `PUBLIC_VISITOR_ENTRY=1`** |
| **D-V12** | **Guide public connecté = bandeau de l'interne** : 5 tuiles (Personnage actif, Alignement, Metamob, Rush Live, Ouvrir Overlay), recherche + Options **entre** le bloc Rush et le bloc Progression, puis **Progression Communautaire** | non connecté : mode local actuel inchangé. La tuile Metamob est un **agrégat serveur** (la clé API ne part jamais au client) ; Rush Live dépend de `showPresence` |
| **D-V16** | **Vérifications** : pseudo Dofus via le ladder Ankama (helper **partagé** `src/server/ladder-pseudo.ts`, repli manuel du toggle God `ladderManualFallback`) et clé Metamob immédiate (`/v1/me`) | **fail-open** sur le ladder (worker indisponible ⇒ `found: null`, jamais un refus d'enregistrement) ; garde + rate limit sur chaque action ; la clé Metamob ne sort jamais du serveur, aucun log du pseudo |
| **D-V15** | **Les assets du produit, pas des glyphes** : serveurs (`assets/dofus/servers`), classes (`DOFUS_CLASSES[].icon`), métiers (`DOFUS_JOBS[].icon`), activités (`ACTIVITY_ASSETS`), aide « Où trouver ma clé API ? » sur Metamob | `ALL_DOFUS_SERVER_ENTRIES` est la **source unique** de l'icône serveur (`ALL_DOFUS_SERVERS` reste la liste de noms validée côté serveur) ; `tests/unit/visitor-assets.test.ts` vérifie que **chaque chemin existe sur disque** (zéro 404 `/_next/image`) |
| **D-V14** | **Coque = chrome public, pas chrome de guilde** : `PublicHeader` + `GalacticFooter` rendus dans le layout, `dashboardHref` reste dans l'espace, chaque onglet porte un **asset du jeu** | D-V6 interdisait le chrome **de guilde**, pas celui du site : sans lui le visiteur était enfermé (seule sortie « Se déconnecter »). Les six chemins d'assets sont vérifiés **sur disque** par `tests/unit/visitor-shell.test.ts` (piège du 404 `/_next/image`) |
| **D-V13** | **Porte d'entrée** : entrée « Mon espace visiteur » dans le menu avatar (tout compte connecté, D-V2) + redirection `/dashboard` et `/` → `/espace-visiteur/general` pour un compte **sans aucune guilde** | une seule règle (`src/lib/visitor-entry.ts`), une seule garde (`src/server/visitor-entry.ts`) ; **jamais** de redirection quand l'interrupteur est fermé, que Discord échoue ou que le compte est banni (fail-closed, anti-boucle `/` ⇄ espace). Aucune migration |

### 1.2 Matrice de visibilité

| Qui regarde ↓ / affiché → | consentant (`showOnDirectory = true`) | non consentant |
|---|---|---|
| **Visiteur** (guide / overlay public) | ✅ pseudo, classe, Dofus + étape, tag `Visiteur` ou `Guilde` | ❌ invisible |
| **Visiteur connecté** (panneau Progression Communautaire) | ✅ nom de personnage, blocs terminés, donjons cochés — **si** `showRushProgress = true` | ❌ absent du panneau, même présent dans l'annuaire |
| **Membre** (guide / overlay interne) | ✅ idem | ✅ **ses propres collègues** uniquement (comportement actuel, inchangé) |

Filtre = **même serveur**. Le serveur d'un visiteur vient de `PublicProfile.dofusServerId`, celui d'une
guilde de `GuildConfig.dofusServerId` — même référentiel (`DOFUS_UNITY_SERVERS`,
`src/lib/presentation-constants.ts`).

**Aucune interaction** : on affiche, on copie `/w <pseudo>` au clic, rien d'autre. Pas de messagerie,
pas de demande d'aide, pas de chat.

### 1.3 Implémentation V2e — annuaire privé (06/11/2026)

| # | Décision | Conséquence |
|---|---|---|
| **D-V18** | **Annuaire privé** : `/visiteurs` et `/visiteurs/<id>` exigent une **session valide + un profil public** ; le serveur lu est **celui du profil**, jamais un paramètre d'URL | un compte sans profil obtient l'écran « crée ton profil », pas la liste — conséquence assumée : un membre de guilde sans profil visiteur ne lit pas l'annuaire (D-V3, aucune lecture inter-guilde). `showOnDirectory: true` est dans **chaque** requête ; 404 sur un profil non consentant ou d'un autre serveur |
| **D-V18 révisé (16/11/2026, D3)** | **Annuaire multi-serveurs, toujours privé** : session + profil public inchangés ; le serveur du lecteur reste le **défaut**, `?serverId=<id>` explore un serveur connu, `?serverId=all` les montre tous | le consentement `showOnDirectory` est **global** : un profil consenti est lisible depuis n'importe quel serveur, liste **et** fiche. Un serveur inconnu est ignoré (fail-soft) ; `noindex` inchangé |
| **D-V19** | **Champs publics** de la fiche : pseudo, serveur, classe, niveau, points de succès, guilde déclarée, métiers, présentation, objectifs, **nombre** de succès de donjons | jamais les mules (`altPseudos`), jamais Metamob, jamais `userId` : les trois sont **absents du `select`**, donc un champ non lu ne peut pas fuir. Aucun agrégat de progression (D-V8) |
| **D-V20** | `PublicRushProgress.characterSlot` est une **chaîne** — `"PRINCIPAL"` ou le slug du personnage — comme les trois tables `PlayerGuide*` | migration `20270128000000_public_rush_progress_slot_text` (table **vide** : aucune perte). Un index entier se décale dès que la liste des mules change : la progression aurait sauté d'un personnage à l'autre |
| **D-V21** | **Progression Communautaire = consentement distinct** — `PublicProfile.showRushProgress` (défaut `false`) | publier ses blocs, sa quête en cours et ses donjons cochés à tout le serveur n'est ni « figurer dans l'annuaire » (`showOnDirectory`) ni « être vu en ligne » (`showPresence`) : réutiliser l'un des deux publierait des progressions **déjà en base** sans consentement. Le panneau exige `showRushProgress` **seul**, n'affiche qu'un nom de personnage et deux compteurs — jamais `userId` ni `publicProfileId` |

## 2. Blocage mesuré avant tout code

| Mesure | Fichier | Conséquence |
|---|---|---|
| `signIn` **refuse** tout compte Discord sans guilde gérée (`NO_MANAGED_GUILD`, journalisé + fail-closed) | `src/auth.ts:64-175` | **un visiteur ne peut pas se connecter** aujourd'hui : c'est la porte d'entrée de la plateforme qu'il faut ouvrir, pas un écran à ajouter |
| `UserProfile` est **cloisonné par guilde** (`guildId` obligatoire, `@@unique([userId, guildId])`, FK `GuildConfig`) | `prisma/schema.prisma:728-888` | un profil public ne peut pas réutiliser cette table |
| La progression est clé `profileId` | `PlayerGuideProgress:3205`, `PlayerGuideResourceCheck:3231`, `PlayerGuideDungeonState:3258` | idem : pas de réutilisation directe |
| La progression publique vit dans **le navigateur** | `src/lib/guest-progress.ts`, `src/lib/rush-dungeon-storage.ts` | à supprimer **après** adoption en base (voir §6) |
| Le serveur de la guilde existe déjà | `GuildConfig.dofusServerId` | rien à créer pour le filtre par serveur |
| **`lastSeenAt` n'est écrit que par `getUserContext`** (dashboard) | `src/server/last-seen.ts`, un seul appelant (`user-actions.ts:523`) | un visiteur n'est **jamais** marqué « vu » ⇒ purge à l'échéance malgré des visites quotidiennes (corrigé par **D-V11**) |
| `getPublicAccount()` rend le profil **entier**, `metamobApiKey` **déchiffrée** | `src/server/public-account.ts:51` + hook `result.publicProfile` (`src/lib/prisma.ts`) | un **`select` explicite / DTO** est obligatoire avant tout passage au client |

## 3. Modèle retenu (option 2)

```text
User (existant)
 ├── Account / Session            (JWT, 8 h)                    ← inchangé
 ├── UserProfile[]                (guildé, guilde-scopé)        ← inchangé
 ├── lastSeenAt                    (Date?)  ← source de la rétention (D-V5, D-V11)
 └── PublicProfile (1:1, userId @unique)
      ├── dofusServerId (NOT NULL), pseudoDofus, classe
      ├── declaredGuildName (nom déclaratif), introduction, objectifs
      ├── alignment / alignmentOrder / alignmentLevel
      ├── dofusLevel, totalXp, successPoints, lastLadderSync
      ├── metamobPseudo, metamobApiKey (chiffrée), metamobVerified
      ├── showOnDirectory, showPresence                     (deux consentements fermés)
      ├── PublicRushProgress[]   (1 ligne = 1 personnage, JSON borné)
      │     guideId, characterSlot,
      │     completedMilestones, completedSteps, bookmarks,
      │     dungeonChecks, currentStep
      ├── PublicProfession[]     (table normalisée, index [metierId, level])
      └── PublicDungeonAchievement[]  (succès de donjon cochés)
```

⚠️ Le schéma **réel** (V1a, l. 910-1008 de `prisma/schema.prisma`) diffère du croquis du 02/11 :
les métiers et les succès sont des **tables dédiées**, pas des JSON — un `Json` ne s'indexe pas, et
l'annuaire filtre par métier.

- **Une ligne JSON par personnage** : la progression d'un visiteur est un **instantané** (lecture/écriture
  atomique, last-write-wins). Les **règles** ne changent pas : `isSequenceBlockedByPrereqs`, cascade,
  verrous de donjons et de palier s'exécutent **avant** l'écriture, côté serveur.
- **Pas** de `profileId` nullable sur les tables existantes : une colonne de propriétaire nullable rend
  un `where` oublié **fail-open**. On refuse ce risque.
- **Pas** de « guilde fantôme » : `GuildConfig.discordGuildId` est requis et unique, et le bot, les crons
  de synchro et les écrans God **itèrent** sur les guildes ⇒ contamination silencieuse.

## 4. RGPD & sécurité (non négociable)

1. **Consentement explicite** à la création (case non pré-cochée) + consentements **séparés** pour la
   visibilité (`showOnDirectory`) et la présence (`showPresence`), tous révocables.
2. **Minimisation** : pseudo Dofus, serveur, classe, mules, métiers, succès, présentation. **Jamais**
   d'e-mail, d'id Discord, de token ni de capture.
3. **Suppression dure** (demande utilisateur, ou bannissement God) : `User` + cascade `PublicProfile` +
   progression. **Aucun archivage.** Un banni qui revient est **déconnecté** et retombe en visiteur
   sans profil.
4. **Export** : un JSON lisible, généré à la demande, borné.
5. **Audit** : toute action God (suppression, bannissement) écrit une ligne existante
   (`GodAccessLog` / `PlatformBan`), jamais un journal parallèle.
6. **Accès** : la liste par serveur est réservée aux comptes **authentifiés** de ce serveur ; pas d'API
   publique, pas d'export en masse, rate limit sur la recherche.
7. **Cloisonnement** : aucune requête d'un visiteur ne porte un `guildId` ; aucune requête de guilde ne
   lit `PublicProfile`, sauf la liste par serveur (lecture, filtrée par consentement).

## 5. Lots

> L'**ordre** vit dans `docs/ROADMAP.md` ; ici, le **quoi** et les dépendances.

### V1 — Compte visiteur + progression en base

**V1a / V1b — livrés le 06/11/2026 (#1279)** : 4 tables, chiffrement Metamob étendu, règle du nom
déclaré, `decideSignInAccess`, garde `requirePublicAccount`, interrupteur `PUBLIC_VISITOR_ENTRY`
(fermé par défaut), audit RBAC des actions (10 gardées, 6 noyaux sortis).

**V1c — écran de profil — livré le 06/11/2026**
- Routes `/espace-visiteur/<segment>` (**D-V6**) : `general`, `mules`, `presentation`, `succes`,
  `metiers`, `reglages`, chacun avec `loading.tsx` / `error.tsx`. Chaque **page** appelle
  `requirePublicAccount()` ; `general` est la seule à utiliser `requirePublicSession()` pour
  porter l'écran de **création** (serveur obligatoire). `touchLastSeen()` est appelé par la
  garde de session (**D-V11**), donc par **toutes** les pages.
- **DTO étanche** : `src/lib/public-profile-dto.ts` (`select` explicite, `hasMetamobApiKey`,
  mules et activités normalisées) — `metamobApiKey` ne sort **jamais** vers un composant client.
- **Migration unique** `20270127000000_visitor_profile_v1c` : retrait du logo (**D-V7**),
  `altPseudos Json?` (mules, même forme que `UserProfile.altPseudos`), `PublicProfession.metierId`
  en **texte** (slug `DOFUS_JOBS` ; l'entier n'avait aucun référentiel stable). `metiers Json`
  reste **non écrit** : la source est la table normalisée.
- **10 actions** `src/server/actions/public-profile-actions.ts` : garde, Zod borné, rate limit,
  `where: { userId }`, cible relue (succès, métier), `revalidatePath` par segment ; suppression
  **D-V10** ; export JSON borné ; `/espace-visiteur/` en `disallow` robots.
- **Rétention** : D-V5 passe dans le code (`ORPHAN_ACCOUNT_RETENTION_DAYS = 365`,
  `src/lib/account-retention-policy.ts`) — le cron ne passe plus `90` en dur.
- **Porte d'entrée livrée le 06/11/2026 (D-V13)** : entrée « Mon espace visiteur » dans le menu
  avatar, redirection `/dashboard` et landing → `/espace-visiteur/general` pour un compte sans
  aucune guilde. Une seule règle (`src/lib/visitor-entry.ts`), une seule garde
  (`src/server/visitor-entry.ts`) : interrupteur fermé, échec Discord ou compte banni n'ouvrent
  **rien** (fail-closed, anti-boucle). **Aucune migration.**
- **Coque livrée le 06/11/2026 (D-V14)** : `PublicHeader` + `GalacticFooter` dans le layout,
  bandeau « Espace visiteur » + `VisitorNav` à six assets réels (`party`, `guilde-et-mules`,
  `parchment`, `trophy-1`, `hammer`, `assets/nav/cog.png`). `dashboardHref` reste dans
  l'espace ; la déconnexion vit dans le menu avatar (plus de bouton maison).
- **Assets livrés le 06/11/2026 (D-V15)** : icône du serveur dans le sélecteur (source unique
  `ALL_DOFUS_SERVER_ENTRIES`), icône de classe dans Identité et Mules, activités en vignettes,
  métiers en icônes, lien « Où trouver ma clé API ? » sur Metamob. Chemins vérifiés sur disque.
- **Vérifications livrées le 06/11/2026 (V1h)** : bouton « Vérifier » sur le pseudo (Identité et
  Mules) et sur la clé Metamob ; helper ladder **extrait et partagé** avec le profil interne ;
  toggle God respecté ; les quatre issues (trouvé, introuvable, indisponible, manuel) passaient
  par un helper dédié. **Retiré le 30/12/2026** (lot `profil-public-nettoyage`) : la vérification
  publique du pseudo et des mules disparaît avec son helper ; seule la clé Metamob reste vérifiée.
- **Ops** : `PUBLIC_VISITOR_ENTRY=1` en **bêta** après contrôle à l'écran (390 / 768 / 1 440).

**V1i — Succès — livré le 06/11/2026**
- `LEVEL_PRESETS` de l'interne (`SuccesTracker.tsx`) : **Tous 1-1000 · 1-99 · 100-149 · 150-199 ·
  200+**. **Extraits** dans `src/lib/succes-level-brackets.ts` (source unique, résolution stricte
  côté serveur) et consommés des deux côtés — les tranches ne peuvent plus diverger.
- La page visiteur (`src/app/espace-visiteur/succes/page.tsx`) lit `Dungeon.level`, `slug` et l'icône résolue :
  `getDungeonAchievementIconUrl` en source unique, borne `SUCCES_DUNGEONS_TAKE` partagée avec l'action.
- Action **batch** `togglePublicDungeonAchievementsBracket` **livrée** : Zod borné (`bracketId` + action fermée), 5/min,
  `where` sur le profil public, cibles relues, `createMany skipDuplicates` ; même geste que `toggleLevelBracketAchievements`
  (interne), **sans** `guildId`.
- Onglet : filtre par tranche, bouton « Valider / Décocher la tranche », icône de succès par ligne,
  lien vers la fiche `/boss/<slug>`.
- Verrou : `tests/unit/visitor-succes-brackets.test.ts` (15 cas) — parité, bornes, résolution stricte, action gardée ; aucun nouvel asset.
- **Mise en page alignée sur l'interne (06/11/2026)** : liste (vignette du boss, niveau, progression,
  tranche) + fiche à droite (succès en grille, « Tout cocher / Tout décocher », lien `/boss/<slug>`),
  **sans bouton de groupe** ; **avis de recherche** (96 siphonnés) servis comme fiches — un avis n'a
  aucun succès à cocher ; onglet **Métiers** sur le modèle du profil de guilde (onglets par catégorie,
  cartes, icônes 24 px, pas de « Gérer ») ; états actifs des filtres portés par `warning`.
  Verrous : `visitor-succes-brackets` **21**, `visitor-metiers-ui` **5**, `visitor-assets` **6**.

**V1d — progression en base + adoption — livré le 06/11/2026**
- `src/lib/public-rush-progress.ts` : Zod **borné** (300 blocs, 500 étapes par bloc, 2 000 donjons,
  emplacement = slug) — au-delà on **refuse**, jamais une troncature silencieuse.
- `src/server/rush-public-store.ts` : `save` (upsert), `adopt` (`createMany skipDuplicates` →
  **idempotent**), `reset` (`deleteMany` ciblé), `load` (existe ?). `publicProfileId` vient de
  `getPublicAccount()`, `guideId` est une **constante serveur**, rate limit sur chaque mutation.
- Guide public : adoption **une fois par emplacement**, miroir **débouncé 2 s**, « Réinitialiser »
  efface aussi la base. **Non connecté : aucun appel réseau**, le `localStorage` reste la source (D1).
- **Migration** `20270128000000_public_rush_progress_slot_text` : `characterSlot` Int → String
  (**D-V20**), table vide par construction.
- Limite assumée : `resources` (5ᵉ clé locale) n'a **pas** de colonne — **mesuré le 09/11/2026** :
  `PublicRushProgress` n'a **aucun** champ `resources` (seuls `completedMilestones`, `completedSteps`,
  `bookmarks`, `dungeonChecks`, `currentStep` existent). La clé reste donc locale, y compris pour un
  visiteur connecté.
- Verrou `tests/unit/public-rush-progress.test.ts` (15 cas) + parité de schéma (16).

**V1e — synchro ladder — livré le 06/11/2026**
- Noyau **extrait** de `updateUserProfile` vers `src/server/ladder-snapshot.ts` (un seul endroit
  pour les deux appels `succès` + `general`) : bornes dures (niveau 1..300, XP 15 chiffres,
  points entiers ≥ 0), **fail-open** (worker absent/lent ⇒ `{}`, la sauvegarde passe).
- Branché sur `PublicProfile` à l'époque : enregistrer son identité **ou** vérifier son propre pseudo
  récupérait `dofusLevel`, `totalXp`, `successPoints`, `lastLadderSync` (timeout 6 s).
  **Retiré du public le 30/12/2026** (lot `profil-public-nettoyage`) : le ladder reste réservé
  au profil interne, la fiche publique est déclarative.
- `classe` n'est **jamais** écrite depuis le ladder : le profil stocke un **id** (`iop`), le
  ladder un **libellé** (« Iop ») — l'écrire casserait le filtre par classe de l'annuaire.
- Verrou `tests/unit/ladder-snapshot.test.ts` (8 cas) · **aucune migration**.

### V2 — Visibilité communautaire

**V2a — guide public connecté** (**D-V12**)

*V2a-1 — bandeau du visiteur — livré le 06/11/2026*
- Bandeau au-dessus du guide : classe + pseudo, serveur (icône + nom), **niveau** et **points de
  succès** (remplis par V1e), lien vers l'espace visiteur. Cinq scalaires
  (`src/lib/public-guide-visitor.ts`), jamais de mule / Metamob / `userId`.
- Page : `getPublicAccount()` **uniquement s'il y a une session** ; anonyme ⇒ aucune requête,
  aucun bandeau, guide inchangé. Les tuiles qui dépendent d'une guilde (Metamob, Rush Live)
  restent hors du public : elles n'ont pas de source côté visiteur.
- Verrou `tests/unit/public-guide-visitor.test.ts` (6 cas).

*V2a-2 — Progression Communautaire — livré le 08/11/2026*
- Consentement **propre** : `PublicProfile.showRushProgress` (**D-V21**), `false` par défaut, colonne indexée
  par migration additive ; règle pure `rush-community-progress`, serveur du lecteur **imposé**, nom de
  personnage seulement.
- Bloc alimenté par les profils **consentants** du même serveur ; détail **par bloc** ; donjons
  requis → qui l'a coché, qui l'a « à faire » (`resolveSequenceDungeons` +
  `PublicRushProgress.dungeonChecks`).
- `GuildStatusPanel` extrait en composant partagé (interne + public), jamais dupliqué.
- **Renommé « Progression Communautaire »** (demande du 06/11) : la version publique ne parle
  jamais de « guilde ».

### V2a — refonte de la surface Rush public (brief du 06/11/2026)

> Retour user (verbatim) : « UI UX encore mauvaise », « la 1ere arrivée doit lui ouvrir une modale
> avec choix classe > alignement > lancer le rush », « tour guidé complet à créer et rejouable via
> un bouton (tour une seule fois) », « reset son rush avec un bouton », « l'image de fond […] est
> flou, renomme en Rush Dofus Sylvestre […] ajoute l'icône du dofus sylvestre à coté », « ma cité
> […] mange de la place bêtement », « je voudrais ceci [vue interne] », « rush live : uniquement les
> visiteurs connectés du même serveur ? », « encourage […] à proposer la création de son profil ».

**Constat mesuré.** Le guide public **connecté** rend aujourd'hui **exactement** la même surface que
l'anonyme (seul un bandeau d'identité a été ajouté en V2a-1). La vue cible est celle de l'**interne**.
Deux causes mesurées pour l'en-tête : ① `.da-guide-hero-art` n'a **aucun `filter: blur`** — le flou
vient de l'**agrandissement** d'une source basse résolution (`object-fit: cover`) ; ② un système de
tour existe déjà (`src/components/tour/tour-provider.tsx`, `ModuleTourReplayButton`) — on le
**réutilise**, on n'en crée pas un second.

**V2a-3 — surface connectée alignée sur l'interne** *— livré le 07/11/2026*
- Bloc du haut : Personnage actif · Alignement · Metamob · Rush Live · Ouvrir Overlay.
  **Fait** : les cinq tuiles, dans cet ordre ; le bandeau d'identité de V2a-1 est **fusionné**
  dans la tuile « Personnage actif » (une seule tuile, comme l'interne).
- **Rush Live = visiteurs connectés du même serveur uniquement**, consentement `showPresence`
  (D-V4/D9), « présence indisponible » si la source manque. La room par serveur est **V2c**,
  **livrée le 11/11/2026** ; V2a-3 affiche la tuile avec l'état réel, jamais un compteur inventé.
  **Fait en V2a-3** : tuile non interactive, texte « présence indisponible ». **V2c** : tuile
  interactive (présence mesurée, consentement opt-in, toasts page **et** PiP).
- **Alignement** : `PublicProfile.alignment` existe en base mais **aucune action ne l'écrit**
  (mesuré) → bouton « renseigner » dans la modale de première arrivée (V2a-4), pas une tuile
  vide. **Fait** : la tuile existante (alignement **déduit des quêtes validées**) est conservée
  telle quelle ; aucune tuile nouvelle ne lit `PublicProfile.alignment`.
- **Metamob** : pseudo + « vérifié » (données déjà présentes côté visiteur) ; jamais la clé.
  **Fait** : `metamobPseudo` + `metamobVerified` ajoutés au DTO (`public-guide-visitor.ts`) et
  à la règle pure `metamobState` (3 états) — **zéro requête neuve**, aucun accès `@/server/`.
- Bloc **« Rechercher une quête » + Options** entre le haut et la progression (anatomie interne).
  **Fait** : le champ a quitté la colonne du détail ; « Options » porte la densité
  (« Masquer les étapes faites »), V2a-4 y branchera « Revoir le tour ».
- Le guide lui-même (blocs, coches, donjons, ressources) reste **le même composant partagé** :
  la parité est verrouillée par `rush-public-parity`, aucun composant dupliqué.
- Verrous : `rush-public-parity` **45** (ordre des 5 tuiles, Rush Live honnête, recherche+Options
  entre tuiles et progression) · `public-guide-visitor` **10** (DTO étanche, liste blanche des
  identifiants `metamob*`, clé non recopiable, `metamobState` ×3).

**V2a-4 — première arrivée (non connecté et connecté)** *— livré partiellement : 07/11 (alignement, mules) puis 08/11 (accueil en 3 étapes)*
- **Tour guidé — livré le 16/11/2026** : deux visites, un seul moteur. La règle pure
  `src/lib/public-tour.ts` porte les étapes ; le `TourProvider` accepte `scope="public"`
  (`storageScope = guildId ?? "public"`, phases `rushPublic` / `visitorSpace` **rejouables**).
  - **Profil perso** : première arrivée sur `/espace-visiteur/general`, **une seule fois par
    navigateur** (`sigilos:visitor-tour-seen`), fermable (Passer / Échap), rejouable depuis
    Réglages (`/espace-visiteur/general?tour=1`). 11 étapes : la nav (8 onglets) puis identité
    et Metamob.
  - **Guide Rush** : visite complète des briques, **connecté ou non**. Le tronc commun couvre
    bandeau, personnage, alignement, overlay, recherche, Options, progression, progression par
    Dofus, chapitres, bloc de quêtes, rail des donjons et ressources ; un compte ajoute
    **Metamob** et **Rush Live**, un anonyme termine sur l'invitation au profil. Rejouable par
    le bouton « Visite guidée » et l'entrée des Options.
  - Aucun second système : même `TourOverlay`, même bulle (déslopée : plus de violet, de
    `glass-premium` ni de `font-black`). Verrou `tests/unit/public-tour.test.ts` **19**,
    `tour-overlay-viewport` **7** adapté au scope public.
- **Alignement réglable — fait**, pour **tout le monde**. Connecté : action `updatePublicAlignment`
  (`src/server/actions/public-profile-actions.ts` + schéma `publicAlignmentSchema`), appelée par
  l'action colocalisée `_actions/public-alignment.ts` (le client public n'importe toujours aucun
  `@/server/`) ; modale `PublicAlignmentModal` (cité → Ordre), l'Ordre étant **vérifié contre la
  cité** côté serveur. Anonyme : **même modale, mode local** (`localOnly`) — aucune écriture serveur,
  la cité pilote la route (`resolveRushRoute`) et l'Ordre est conservé dans le navigateur.
  `PublicProfile.alignmentOrder` entre dans le DTO (`PublicProfileView` + `select`). La tranche reste
  déduite des quêtes validées.
- **Mules déclarées — fait.** `altPseudos` entre dans `PublicGuideVisitor` (`mules: {pseudo, classe}[]`,
  déjà publique dans l'annuaire) et `GuestCharacterModal` les propose en un clic ; la progression en base
  étant clé par `characterSlot`, une mule est un emplacement comme un autre.
- **Accueil de première arrivée — fait le 08/11/2026** : 3 étapes qui délèguent aux sélecteurs existants
  (drapeau local, rejouable via Options). **Reste** : le **tour guidé spotlight** (le `TourProvider`
  n'est monté que dans le dashboard — lot séparé).
- **Porte de départ — 25/11/2026 (PR #1540)** : l'accueil reste **optionnel** (« Passer »), mais les
  **nouvelles coches** sont bloquées sans personnage (`resolveRushStartState`) — la lecture et la
  décoche restent libres. Une carte persistante prend le relais : **personnage → cité (optionnelle,
  « Plus tard ») → « Commence ici »**. La PiP reçoit `characterReady` et gate ses écritures ; un
  bandeau y dit ce qui est masqué. Aucune migration.
- Tour **rejouable** par un bouton « Revoir le tour », et **une seule fois** en automatique
  (drapeau local par visiteur). Réutilise `ModuleTourReplayButton` + `tour-provider`.
- « Ma cité » (Bontarien / Neutre / Brâkmarien, `PublicRouteChoice`) quitte la barre : elle vit
  dans la modale et reste un **chip compact** ensuite (elle « mange de la place » aujourd'hui).

**V2a-5 — en-tête du guide** *— livré partiellement le 07/11/2026*
- Titre **« Aventure Rush Sylvestre »** + **icône du Dofus Sylvestre** à côté
  (`/module-dofus/Dofus_Sylvestre.png`). **Fait.**
- Image de fond **nette** : le flou n'était pas un `filter` mais l'agrandissement d'une source
  basse résolution en `cover`. **Fait** : l'image de fond est **supprimée**, le bandeau garde le
  dégradé peint de la DA ; le Dofus est posé à côté du titre. Prop `heroArt` retirée.
- **Corrections demandées le 07/11** (retour user sur V2a-3) — **faites** :
  « Ma cité » (les trois cités) **quitte la barre** → sous-menu radio de « Options » (le choix
  pilote toujours `resolveRushRoute`) ; le conseil « Conseillé dès le Niv. 200 » **n'est plus
  affiché** (public **et** interne) ; « Mon espace visiteur » monte dans le **bandeau du titre** ;
  le **pseudo est le déclencheur** du changement de personnage (bouton « Changer de personnage »
  supprimé) ; **Metamob est cliquable** → espace visiteur (le formulaire et les actions y sont
  déjà : aucun import `@/server/` dans le client) ; **le guide anonyme n'affiche ni Metamob ni
  Rush Live**.
- Bouton **« Réinitialiser »** : **mesuré le 08/11** — il est déjà dans la barre, rien à coder.
- **Soldé par V2a-4 (07-08/11)** : l'**alignement** (action `updatePublicAlignment`, modale cité → Ordre, vérifiée côté serveur) et les **mules déclarées** (`altPseudos` proposés dans `GuestCharacterModal`) sont **livrés**. Les deux « restes » qui figuraient ici étaient un pointeur périmé.

**V2a-6 — invitation au profil (anonyme) — livré le 08/11/2026**
- Le guide non connecté **encourage** à créer son profil visiteur (progression sauvegardée,
  qui a coché quoi, présence) — sans bloquer la lecture : CTA discret, jamais une modale forcée.
  **Fait** : CTA anonyme « Créer mon profil visiteur ».

**V2b — Succès Donjons visiteurs** (**D-V9**) — **absorbé par F16**, **livré le 11/11/2026** (hub `/visiteurs`, vue « Succès en commun »).
- Vue « qui a quoi » entre visiteurs du **même serveur**, `showOnDirectory: true` dans chaque requête, bornée : 500 lignes de coches, **200 profils** affichés (au-delà, l'écran le dit), **12 membres par colonne** (le reste est compté).
- La fiche publique d'un boss **reste en lecture seule** (décision du 11/11/2026) : le visiteur coche déjà ses succès dans `/espace-visiteur/succes`, un second chemin d'écriture n'apporterait rien.
- Le **hub** rassemble Profils / Succès en commun dans `/visiteurs` (`?vue=succes`), avec une entrée dans la navigation de l'espace visiteur (7ᵉ onglet) — plus besoin de passer par « Explorer ».
- Aucune migration. Verrou `tests/unit/visitors-hub.test.ts` **18**.

**V2c — Rush Live visiteurs** — **livré le 11/11/2026** (décision : **aucune migration**)
- Room **SSE par serveur** (`public:rush:live:<serverId>`), le serveur vient **du profil** — aucun
  paramètre d'URL. Événements **par bloc** : bloc validé / Dofus obtenu, titre résolu en base
  (`GuideMilestone` borné au guide Rush) et pseudo déjà public : **aucun texte libre client**.
- **Consentement `PublicProfile.showPresence`** : le brief initial prévoyait `@default(true)` +
  reprise. La mesure a montré que le schéma et `tests/unit/public-profile-schema.test.ts` exigent
  l'inverse (« on publie des volontaires »). **Décision du 11/11** : le défaut reste `false`, la
  tuile Rush Live propose « Afficher ma présence » en un clic (`updatePublicPresence`). Recevoir
  les événements ne demande pas le consentement ; être vu (présence + validations) le demande.
- Présence éphémère Redis (ZSET + hash, TTL 45 s, battement 20 s) : **zéro écriture Postgres**.
  Redis indisponible ⇒ « présence indisponible », jamais un « 0 en ligne ».
- Toasts dans la page **et** dans la PiP (`PublicRushLiveToast`, même DA que l'overlay), tuile
  réelle (N en ligne / personne en ligne / connexion… / indisponible) + modale des présents.
- Verrou `tests/unit/public-rush-live.test.ts` (23 cas) ; `public-guide-visitor` étendu de
  `showPresence` (le consentement du visiteur lui-même) ; `rush-public-parity` réécrit sur l'état
  réel. Aucune migration.

**Chantiers 2→5 — ordre convenu le 11/11/2026** *(une PR, un commit par chantier)*

- **Chantier 2 — Échanges Metamob entre visiteurs — RETIRÉ le 30/12/2026 (lot `profil-public-nettoyage`)** :
  la vue `?vue=echanges`, son cache et son UI sont supprimés ; seul le Metamob déclaré/vérifié
  reste sur la fiche. *Historique livré le 11/11/2026 :*
  troisième vue `?vue=echanges` du hub ; Metamob en **lecture seule** (`getQuestMatches`, `limit`
  max **50** mesuré le 11/11/2026), quête Ocre/Éternelle Moisson détectée par `quest_type.slug`
  + repli ; croisement avec les `PublicProfile` du **même serveur** + `showOnDirectory` ;
  **pseudo Metamob affiché dans cette vue seulement** (décision du 11/11/2026 : sans lui, pas de
  contact) + lien « Contacter sur Metamob » ; aucun envoi de proposition. Cache Redis **120 s**
  (matches) / **600 s** (quête) par lecteur, invalidé par `updatePublicMetamob`, aucun secret
  dans le cache. Veille : `docs/reference/METAMOB-API.md`, skill `.agents/skills/metamob-api/`,
  `scripts/check-metamob-api.mjs` (clé **obligatoire**, pas de hook), siphon volatile
  `src/temp/metamob-api-siphon.mjs`. **Correctif mesuré** : `/v1/quests` (liste privée) n'était
  pas reconnu comme ressource utilisateur → cache partagé/circuit ouvert ; corrigé + test.
  **Fiche visiteur** : URL `/visiteurs/<pseudo>` (cuid accepté en repli, choix si deux profils
  du même serveur portent le pseudo) et formulaire Metamob en **fiche liée** (vérifier /
  remplacer / délier) — aucun changement de schéma.
- **Chantier 3 — Rush Live visiteurs** : SSE + Redis (pattern `src/lib/sse.ts`), room par
  `dofusServerId`, notifications bloc/Dofus dans le **guide navigateur** (même DA que l'overlay),
  `PublicProfile.showPresence` **activé par défaut** (migration + reprise des profils existants, à
  confirmer) ; le consentement sert à **être vu**, pas à recevoir.
- **Chantier 4 — Finitions anonymes F1→F7** — **livré le 11/11/2026** (voir « V2f »).
- **Chantier 5 — Studio E2** (`REFONTE-EDITEUR-RUSH.md` §3).
- **Fiche visiteur — deslop (première passe livrée le 11/11/2026)** : espace visiteur ▸ Général —
  carte Ocre compacte (étape, progression, Gardiens/Archimonstres, synchro 5 min + bouton) et
  **Registre Metamob** compact (pseudo, statut, menu vérifier/remplacer/délier) ; fiche lecture
  seule allégée (un bandeau de chiffres, Présentation/Objectifs en un panneau, métiers en chips).
  **Affinage validé par le user le 15/11/2026** : plus rien à faire (assets et hiérarchie acceptés).
  **Metamob Ocre (11/11)** : onglet et titre renommés, icône archimonstre, filtre Tous / Boss /
  Archimonstres (`?type=`), monstres rangés par type avec icônes (types du template Metamob,
  images `Archimonstre` par nom, repli bestiaire), en-tête allégé.
- **Reportés** : nettoyage des images (V-C, le local n'a pas tous les donjons — le VPS est la
  référence), V-D2, route publique du bloc B, V2d, V3.

**V2d — Ladder serveur — ABANDONNÉ le 15/11/2026**
- Décision user : **on ne fait pas** de classement entre visiteurs. Conservé ici comme trace, aucun lot.

**V2e — Liste des profils du serveur — livré le 06/11/2026**
- `/visiteurs` (liste) et `/visiteurs/<id>` (fiche), **connectés seulement**, `noindex` : filtres
  classe / métier, recherche bornée (40 car.), pagination par curseur stable (`id` décroissant).
- Règles pures `src/lib/public-directory.ts` (bornes, `where`, DTO de **liste** sans mule / Metamob / `userId` ; **fiche** enrichie V5 bis : mules, activités, succès/avis plafonnés, Metamob vérifié, Rush sous `showRushProgress`) ;
  requêtes `src/server/public-directory.ts` (`showOnDirectory` + `dofusServerId` du lecteur, **aucun
  `guildId`**). La barre publique regroupe **Guides + Guildes + Visiteurs** sous « Explorer », chaque
  entrée portant un asset Dofus réel (menu `details` natif : les liens restent dans le HTML servi).
- Verrou `tests/unit/visitor-directory.test.ts` (18 cas) : filtres bornés et jamais bloquants, périmètre
  imposé par la requête, liste blanche du DTO, pages gardées + 404 hors périmètre.
- **Aucune statistique agrégée** (D-V8) et **aucune migration**.

### V3 — God des visiteurs

> **Décision du 16/11/2026** : V3 vit **dans la partie guildes** — sous-vue
> `/god?tab=guilds&vue=visiteurs`, pas un nouvel onglet (le God en a déjà trop). Le lot est
> mené **avec la refonte UI de la partie guildes** (retrait du slop : cartes violettes,
> `font-black`, rayons > 12 px, couleurs en dur). **V3-a (16/11)** : liste en **lecture seule**
> (pseudo, serveur, personnage, consentements, pagination URL) gardée `isSuperAdmin`, DTO sans
> mule / Metamob / `userId`. **V3-b (16/11)** : réinitialisation des 3 consentements (réversible,
> idempotente, garde d'état, rate limit, journal `GOD_CONFIG_OVERRIDE` sans `discordId`).
> **V3-c (16/11)** : **ban `PlatformBan` puis suppression complète du `User`** (cascade), refus
> fail-closed si le compte possède une guilde, confirmation `SUPPRIMER`, rate limit 3/min ; fiche
> détail `?visiteur=` et boutons `Bannir` / `Bannir + supprimer`. Verrou `god-visitors` **26**.

- Liste, détail, modification, suppression, bannissement (`PlatformBan`), réinitialisation de la visibilité.
- Aucune donnée personnelle dans les logs ; volumes uniquement.

## 6. Ce qu'on supprime (et quand)

1. `src/lib/guest-progress.ts` + `src/lib/rush-dungeon-storage.ts` : **après** V1d (adoption), pas avant —
   sinon les visiteurs déjà en cours perdent leur rush.
2. Le stockage local du guide public (`sigilos_rush_route_<slug>`, `<préfixe>resources|steps|…`) : même
   séquence.
3. Les tests de parité correspondants suivent la suppression ; **aucun** test n'est désactivé.

## 7. Pièges

- **Ne pas** élargir `signIn` sans vérifier qu'aucune garde ne s'appuie sur la seule présence d'une
  session (`auth()` seul) : la règle du dépôt est `getUserContext` **+** RBAC par page **et** par action.
- **Ne pas** réutiliser `showPresence` (préférence de présence de guilde) pour la visibilité serveur :
  sémantique différente, consentement différent.
- **Ne pas** exposer `PublicProfile` dans une page de guilde non filtrée : la seule lecture autorisée est
  la liste par serveur, consentement actif.
- **Ne pas** passer le `serverId` depuis le client : il est **résolu côté serveur** (profil).
- Un `PublicRushProgress` illisible ⇒ **refus** (fail-closed), jamais un état vide qui écraserait la
  progression.
- **`showPresence` existe deux fois** : `UserProfile.showPresence` (présence de guilde) et
  `PublicProfile.showPresence` (D9) — ne jamais confondre les deux au branchement.
- **`touchLastSeen` avant tout** : la purge ne « voit » que `User.lastSeenAt` (D-V11). Un écran visiteur
  qui ne l'écrit pas est un bug de rétention, pas un détail.
- **DTO obligatoire** : le hook `result.publicProfile` déchiffre `metamobApiKey` en lecture ; un profil
  passé brut à un composant client fuit la clé dans le payload RSC.
- **Ne pas dupliquer `GuildStatusPanel`** : l'extraire en composant partagé (deux alimentations), sinon
  la parité guide interne / public se re-casse à la première évolution.

**V2f — finitions demandées le 08/11/2026** *(livré en deux lots le 08/11 : F8→F11, puis F12→F15 + F17a ; **F17b livré le 10/11** ; reste F1→F7, F16)*

> **Décisions tranchées le 08/11/2026** : ① **F2** = export **et** import d'un fichier JSON, dans l'interface anonyme ; aucun secret dedans. ② **F13/F15** = vérification du pseudo **bloquante avant** création (espace et mule), repli manuel seulement si le God l'active. ③ **Pas de Metamob anonyme** : la clé API est un secret, elle reste chiffrée en base derrière un compte ; le CTA (F5) dit ce que l'anonyme perd.

> **Décisions complétées le 08/11/2026 (retours en cours de session)** :
> ④ **F11** — la modale de retour s'ouvre pour **tout le monde** (plus de toast qui affichait l'URL brute). Un visiteur **non connecté** n'y voit que l'encart **Discord Sigilos** — lien cliquable + « ouvre un post dans le canal associé » pour les captures — et un seul bouton Fermer. Un **compte connecté** garde le formulaire complet (catégories, position, description). Comme `isGuest` est codé en dur à `true` par le guide public, la session lui est transmise **séparément** (`feedbackSignedIn`), et le panneau reçoit `onlyDiscord = isGuest && !feedbackSignedIn`. Le panneau est monté **hors** de `.da-hero` (il y était rogné, et ses enfants sont plafonnés à `z-index: 2` sous le dock `sticky` à 30).
> ⑤ **Destination d'un retour** — `submitQuestFeedbackAction` (guilde) et `submitVisitorFeedbackAction` (surfaces publiques connectées) écrivent un `SupportTicket` (`origin: FEEDBACK`), notifient le God (`USER_FEEDBACK`) et poussent un embed Discord (`questFeedbackChannelId`, repli `godNotifyChannelId`). Le visiteur retrouve ses retours et les réponses dans « Mes signalements » (`/espace-visiteur/general`) ; un compte sans guilde reste anonyme dans le tracker membre. Le **tri côté God** (un seul endroit `?tab=tickets`, refonte UI/UX, module `ticket-bot` à revoir) est livré le 15/11/2026 ; la fusion est livrée le 14/11/2026.

**V2f — ce qui est livré (mesuré, 08/11/2026)**

- **F8** — frise et palier « Graine » retirés (le `h1` reste en `sr-only`), `.da-stage`/`.da-pips` et
  `rush-dofus-stage.ts` **supprimés** (plus aucun consommateur).
- **F9** — bandeau de rappel sous Tous/En cours/Faites/Verrouillées retiré (`.da-banner*`), la
  **description** du bloc conservée.
- **F10** — clignotement du mode clair : thème lu dans un *layout effect* isomorphe, donc **avant peinture**.
- **F11** — panneau de retour monté **hors** de `.da-hero` (il y était rogné) : non connecté = **Discord seul**,
  compte connecté = formulaire complet (`onlyDiscord = isGuest && !feedbackSignedIn`).
- **F12** — menu compte sur des assets du jeu : `modules/guild.png`, `game-icons/house.png`,
  `modules/character.png` (`UserRound` supprimé).
- **F13 / F15** — pseudo vérifié au **ladder avant** création (seul `false` bloque, `null` reste fail-open) ;
  les mules **nouvelles** seulement, sur le serveur du profil.
- **F14** — clé Metamob validée par `/v1/me` **avant** écriture, fail-closed ; le pseudo renvoyé fait foi.
- **F17a** — les quatre panneaux de métiers occupent une seule cellule (`forceMount` + `visibility: hidden`).

**V2f — finitions anonymes (F1→F7) — livrées le 11/11/2026**

- **F3/F4** : la rangée des tuiles respire (`gap-4`) ; recherche + Options espacés, champ élargi.
- **F5** : l'espace libre de la rangée anonyme dit ce qu'un profil apporte (communauté, sauvegarde,
  Metamob Ocre) — **sans second bouton** : le CTA du bandeau reste la seule action mise en avant.
- **F6** : prérequis multiples — la page publique **et** le guide membre ouvrent la **même modale
  que l'overlay** (`RushOverlayPrereqModal`) depuis une seule ligne « N quêtes à terminer avant ».
  Le repli `<details>` et son module (`RushPrereqCollapse`, `rush-prereq-display`) sont supprimés.
- **F1** : panneau unique « Ma progression par Dofus », fusionné avec « Progression Communautaire »
  (onglets **Moi / Communauté** pour un compte ; aucun onglet pour un anonyme). **Chaque Dofus est
  cliquable** et ouvre une **fiche partagée** (`RushDofusDetailModal`, aussi utilisée par le guide
  membre) : quêtes avec leur **asset** et leur statut **Validée / En cours / À faire**, membres
  engagés en lignes compactes. L'Ocre affiche **deux mesures séparées** (blocs + captures Metamob)
  et son **icône** ; la communauté est chargée **à la demande** (une requête, pas d'effet qui
  s'auto-annule).
- **Repère ≠ verrou (11/11/2026)** : un donjon requis (ou un prérequis) bloque la **validation**
  d'une quête, jamais le repère « j'en suis là ». `data-here` est posé même sur une carte
  verrouillée (overlay, page publique, guide membre), avec sa DA propre.
- **Badge Ocre des donjons (11/11/2026)** : la pastille collée sur la vignette du boss est retirée ;
  l'asset `ocre.png` et « capturé / à capturer » vivent **dans la ligne de texte**.
- **F2** : export/import JSON de la progression locale (5 clés + personnage + route d'alignement),
  borné, refusé s'il est douteux, **aucun secret** ; dans Options, anonyme seulement.
- **F7** : `data-quality="low"` sur la racine de l'overlay — la règle CSS existait, elle n'était
  jamais appliquée : la PiP est nette, le guide plein écran garde la gouache.
- **F16** : livré le 11/11 (hub + succès en commun).

**F17b — annuaire « métier + niveau » — livré le 10/11/2026**

- `?metier=forgeron&niveau=100` filtre les profils dont la profession est **au moins** à ce niveau
  (`level: { gte }`, porté par l'index existant `@@index([metierId, level])`).
- Le niveau n'est lu **que** si un métier valide est présent : `?niveau=100` seul est ignoré, et
  `buildVisitorDirectoryHref` le retire quand le métier disparaît. Bornes **1..200**, texte et
  valeurs hors plage ignorés (fail-soft, jamais une page blanche).
- Écran : 3ᵉ menu « Niveau » (paliers 50/100/150/200), rendu **seulement** avec un métier actif, via
  le `FilterMenu` existant (exclusivité, Échap, clic extérieur) — aucun contrôle natif.
- **UX (10/11, retour user)** : l'option active est **visible** (fond `elevated`, coche, `aria-current`) —
  le fond `surface` se confondait avec le panneau ; un clic sur une option **ferme** le menu avant la
  navigation (`onClickCapture`) au lieu de le laisser ouvert après la sélection.
- Verrou `tests/unit/visitor-directory.test.ts` **27** (+9) · aucun test désactivé · **aucune migration**.

**Ocre public ISO — livré le 09/11/2026 (PR #1315)**

- `OcreQuestPanel` devient la **source unique** : liste, recherche, onglets, stepper ±1 et retour
  d'écriture ; la modale publique « Marquer » **disparaît**.
- Peau **DA** sur la modale publique (`daScopeProps(useDaTheme())` — le guide monte déjà `DaThemeProvider`) ;
  **clé Metamob repliée** derrière « Modifier » quand le compte est vérifié ; accusé « Enregistré sur Metamob ».
- Options **Gardiens / Archis** + ligne **zone · subzone** (`/v1/quests/{slug}/zones`, **même** clé de cache
  Redis que l'interne) ; lecture bornée **200 → 400** (la quête compte 337 cibles).
- Écriture publique par `useOcreWriteQueue` à **envoi injecté** (`patchPublicOcreMonster`) : même file de
  sérialisation, aucun chemin dupliqué. Règle pure `classifyOcreType`. Verrou `rush-overlay-ocre` **41**.

**Hero de l'overlay — livré le 09/11/2026 (PR #1316)**

- Sous **700 px de haut**, la densité `wide` est plafonnée à la hauteur de `normal` (**112 px**) : la bande
  vide de **276 px** disparaît, la liste remonte d'environ **170 px**. CSS seul, grand écran intact,
  aucun contenu, bouton ni libellé déplacé. Verrou `da-wakfu` **+2** (le plafond **et** la règle
  `276px / 30vh` restent tenus).

> **Livré le 08/11/2026 (suite de session)** — **F12** le menu compte reprend l'asset de la barre
> (`modules/guild.png`, `game-icons/house.png`, `modules/character.png` : deux `LayoutDashboard`
> identiques et un `UserRound` disparaissent) ; **F13** `createPublicProfile` interroge le ladder
> **avant** d'écrire (seul `false` bloque, `null` reste fail-open, toggle God honoré) ; **F14**
> `updatePublicMetamob` prouve la clé par `/v1/me` **avant** écriture — une clé refusée ne remplace
> plus une clé qui marchait (fail-closed, l'ancienne est conservée) ; **F15** seules les mules
> **nouvelles** passent au ladder, sur le serveur du profil ; **F17 (1/2)** l'onglet Métiers ne fait
> plus bouger l'écran (les quatre panneaux occupent une seule cellule : Élevage = **1** métier contre
> 6 et 7 ailleurs).
> **Reste** : ~~**F1→F7** (finitions anonymes)~~ **livrés le 11/11/2026** (voir « V2f » ci-dessous). **F16** est livré le 11/11/2026 (hub + succès en
> commun ; la coche sur la fiche boss publique est écartée). **F17 (2/2)** est livré le 10/11/2026 (filtre `?niveau=` couplé au métier,
> voir « F17b » ci-dessus).

*Guide public — anonyme*
- **F1** Avancement **par Dofus** pour l anonyme, alimenté par la progression **locale** (mêmes clés d étapes), sans serveur.
- **F2** Import/export du profil local : tout vit dans `localStorage` ; un nettoyage de cookies perd progression, cité et alignement. Proposer un **fichier** JSON (export/import), jamais une synchro serveur implicite.
- **F3** Espacement des tuiles (Personnage / Alignement / Overlay trop serrées) et **Metamob remis dans l alignement** des tuiles.
- **F4** Aérer la rangée « Rechercher une quête + Options ».
- **F5** Dire à l'anonyme ce qu'il **perd** (communautaire, sauvegarde multi-appareils) près du CTA — **recouvre le CTA de V2a-6** : un seul geste à coder.
- **F6** Prérequis nombreux : 12 chips illisibles → liste repliable.

*Guide public — rendu*
- **F7** Aspect « granuleux » du guide navigateur alors que l overlay est net (grain / filtre de la DA à vérifier).

*Overlay*
- **F8** Retirer « Rush Sylvestre » et « Graine » du bandeau (redondants).
- **F9** Supprimer le bandeau de rappel sous Toutes / En cours / Faites / Verrouillées.
- **F10** Mode clair : clignotement avant stabilisation.
- **F11** Modale « Signaler un bug » : passe **sous** le contenu (z-index) + ajouter le lien du Discord support.

*Espace visiteur connecté*
- **F12** Menu : assets Dofus pour « Mes guildes », « Tableau de bord », « Mon espace visiteur ».
- **F13** Création de profil : vérification du pseudo **bloquante avant** la création (mécanique de l'interne), repli manuel si le God l'autorise.
- **F14** Metamob : refuser l'enregistrement d'une clé invalide (`/v1/me` avant écriture) ; la clé ne doit plus disparaître sans retour.
- **F15** Mules : vérification du pseudo **bloquante** à l ajout.
- **F16** Succès : ~~bouton « mes succès sur ce boss » dans chaque donjon~~ **livré le 11/11/2026** (vue « succès en commun » sur `/visiteurs`). La coche sur la fiche boss publique est **écartée** : `/espace-visiteur/succes` la porte déjà.
- **F17** Métiers : l'onglet Élevage fait bouger l'écran ; lier métier ↔ quête (« qui a ce métier à ce niveau »).
