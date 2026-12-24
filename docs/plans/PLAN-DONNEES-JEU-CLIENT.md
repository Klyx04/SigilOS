# 🎮 Données de jeu — client Dofus primaire, fiches & Ressources

> **Statut** : référence du chantier (mesures, décisions, lots). L'ordre et les rangs vivent dans `docs/ROADMAP.md` (rangs 31, 70 et 77).
> **Dernière mesure** : 24/12/2026, `dev` `2f7925499`, client stable local `3.8.4.9` (beta `3.8.8.17`).
> **Périmètre** : pipeline de données de jeu, fiches encyclopédie, refonte des 6 onglets Ressources, preuve d'éjection des providers, **nettoyage du module God « Données de jeu »**. Les **placements de donjons** sont cadrés en §5 (hors lots 0–5). L'extraction du client est **privée et hors dépôt** (jamais commitée). Les **rendus de classes / skinator** vivent dans `docs/plans/PLAN-RENDUS-PERSONNAGES.md` (parking).

---

## 1. Objectif et principes

1. **Client Dofus local = source primaire** (objets, panoplies, recettes, effets, monstres, sorts, donjons, quêtes, succès, icônes), lu par une tâche locale planifiée sur le PC ; le code d'extraction reste **privé et hors dépôt**. **Le VPS n'accède jamais au client.**
2. **Curation God toujours en tête, jamais écrasée** par un import automatique.
3. **DofusDB et Dofensive conservés mais amovibles** : enrichissement et secours, chacun désactivable (`GAME_DATA_PROVIDER_*`), sans casser l'application.
4. **Aucune dépendance à DofusDude** (code, binaire, donnée ou licence GPL) : inspiration d'architecture uniquement (client → snapshot versionné → diff).
5. **Une seule source de vérité par règle** ; aucun correctif dupliqué entre deux écrans.
6. Un lot = une branche = une PR → `dev`. Aucune suppression automatique de données ; secrets hors dépôt ; prod non touchée.

---

## 2. État mesuré (21/12/2026)

### Livré
- **Lot 0** (#1657) : `src/lib/game-data-providers.ts` (registre pur, capacités, kill-switch `GAME_DATA_PROVIDER_*`, `assertGameDataProviderEnabled`) ; routes `/api/dofusdb/{search,items,recipes}` locales avec `recipe`, `itemSet`, `updatedAt`, `conditions`, `isSaleable` ; diffs `GameItemSet` journalisés ; items dépréciés ressuscités ; rattrapage panoplies complet (40 pages) quand local < distant ; `data-watch` déclenche une passe complète ITEMS sur vraie hausse distante.
- **Correctif passe ITEMS** (#1660) : plus de téléchargement d'icônes concurrent dans le catalogue ; arrêt propre avec reprise automatique au même lot (`nextSkip`, statut OK).
- **Lot 1a (21/12/2026, hors dépôt, non versionné)** : extraction locale privée opérationnelle sur le client stable `3.8.4.9` — objets (21 881), panoplies (961), recettes (4 768), types (238), effets (899), caractéristiques (123) ; snapshots hashés, diff `NEW / MODIFIED / REMOVED`, sondes + sentinelles.
- **Lot 1b (23/12/2026, hors dépôt, non versionné)** : 24 adaptateurs ajoutés → **31 datasets** — bestiaire (monstres, races, super-races), sorts (sorts, niveaux, états, types, classes), géographie (mondes, super-zones, zones, sous-zones, cartes), donjons + salles tactiques (`dungeon_maps`, 844 salles), quêtes (quêtes, étapes, objectifs, catégories, types) et succès (succès, objectifs, catégories, récompenses) ; commandes `maps --dungeon 210` et `icons` (WebP local) ; snapshots `3.8.4.9` et `3.8.8.17` (31 datasets chacun) ; diff mesuré : 22/31 datasets changent (items +196/~788/−244, achievements −755, monsters 5 205 grades modifiés) ; 37+ tests unitaires, sentinelles réelles (Puits des Ombrâmes #210, Bouftou Royal #147, quête 2136, succès Charbosaures #9134).
- **Lot 2 (23/12/2026, PR #1704 mergée)** : transport + ingestion + God, **sans aucune écriture dans les données de jeu**.
  - Outil privé (hors dépôt) : pack **NDJSON gzippé** par dataset (~10 Mo ; max 2,6 Mo/dataset) + `changes.ndjson.gz` (journal compact borné : 500 entrées/dataset, 12 champs, valeurs bornées) + manifeste de transport (~27 Ko) ; commandes `push` / `sync` (extraction incrémentale → pack → envoi, `--dry-run`, `--json`, code 2 si anomalie) ; envoi idempotent init → PUT datasets manquants → changes → complete, retry borné 429/5xx, `.sync-state.json` (aucun envoi si déjà à jour) ; script PowerShell + tâche planifiée Windows quotidienne (12:30, rattrapage, journal local) et raccourci manuel.
  - Bêta : migration additive `20270213000000_add_game_data_client_snapshots` (`GameDataSnapshot`, `GameDataSnapshotDataset`) ; routes machine `/api/game-data/ingest/snapshots` (`init`, `PUT datasets/[name]`, `PUT changes`, `POST complete`) avec secret dédié `GAME_DATA_INGEST_SECRET` (temps constant, fail-closed), rate-limit Redis, manifeste Zod borné (≤ 256 Ko, allowlist des 31 datasets), corps lus en flux borné (gz ≤ 4 Mo), hash + taille vérifiés avant écriture atomique, reprise `missing[]`, rejeu complet = no-op ; stockage `private_uploads/game-data/snapshots/<version>/<sha12>/` rétention **2 versions complètes** + brouillons > 7 j purgés (DB + disque).
  - Worker BullMQ (même file `game-data-sync`, `kind: client-snapshot`) : lecture **en flux** de `changes.ndjson.gz`, lignes revalidées, journal `GameDataChangeLog` (runId idempotent, 500 entrées/dataset), **alerte God uniquement** si vrais changements ou anomalie (dédupliquée par snapshot, aucune alerte sur passage vide).
  - God : onglet **Données de jeu → Outil client** (version client, snapshots, anomalies, diff par dataset cliquable → modale Journal existante, datasets reçus) + badge « Version client » dans le Tableau ; `/god/game-data` garde sa garde fail-closed.
  - Preuves : bundle réel `3.8.8.17` = 9,6 Mo / 31 datasets / 2 965 entrées de changements / anomalie `achievements` bloquante ; envoi réel de bout en bout contre les routes locales (31 datasets + changes, rejeu `already-complete`) ; 62 tests unitaires dédiés + `worker-module-graph`.

### Constats
- **Lot 0 bis (vérifié le 21/12/2026)** : en **bêta**, `Sceau des Charbosaures` #34720 est servi en local (`updatedAt` 2026-12-21T11:11:57Z) avec ses pièces 34719/34721 (passe ITEMS passée). En **local**, `GameItem` (21 886) et `GameItemSet` (938) sont gelés au 26/10 ; face aux 961 panoplies DofusDB, **23 manquent** : ids 370, 507, 1106, 1107, 1114–1124, 1128–1135 (dont `Panoplie des Charbosaures` 1107). Le client stable `3.8.4.9` porte 961 panoplies et #34720. **Reste** : confirmer `GameItemSet` 1107 et les 23 panoplies en base bêta (pas d'endpoint public) ; cause exacte du manque de #34720 en local non mesurée en base.
- **Recherche/fiche Ressources** : `/api/dofusdb/search` est local d'abord (aucun repli réseau si la base répond) ; `ItemSearchPanel` affiche déjà recette/panoplie/conditions/vendabilité et appelle `/api/dofusdb/recipes/[id]`. Il manque l'**obtention** (monstres, taux, zones, quêtes, succès), l'**utilisation**, les **paliers de panoplie**, les liens vers monstres/quêtes ; le texte « Voir la fiche DofusDB pour l'obtention » subsiste. `src/lib/ressources/encyclopedia-display.ts` n'est branché que partiellement.
- **Recherche de variantes** (`src/server/actions/dofus-variants-actions.ts`) : déjà 100 % locale sur `GameItem`, mais dépend d'un catalogue à jour (d'où l'invisibilité des nouveautés tant que la passe complète n'est pas rattrapée).
- **Refonte des 6 onglets Ressources** (Almanax, Actualités, Encyclopédie, Créateurs, Liens & Outils, Guides) en DA Gouache : **pas commencée**.
- **Extraction locale** : **privée et hors dépôt** (non versionnée, aucun code ni chemin dans le dépôt) ; `scripts/siphon-tactical-maps.py` est **périmé** pour `3.8.4.9` (il cherche `mapData.cellsData` et `mappositionroot` alors que `cellsData` est à la racine et les positions dans `mapsinformationdataroot`).
- **8 scripts Python utilisent encore UnityPy** : `siphon-achievements.py`, `siphon-dofusdex.py`, `siphon-guild-missions.py`, `siphon-mapmonde-client.py`, `siphon-npcs-client.py`, `siphon-quest-prerequisites.py`, `siphon-tactical-maps.py`, `siphon-unity-bestiary.py` ; leur périmètre est repris progressivement hors dépôt, sans ajout de code au dépôt.
- **DofusDude encore très présent** : `src/lib/dofusdude-client.ts` (API items + quêtes), `/api/dofusdude/search`, repli de `/api/dofusdb/search`, pickers Services (`dofus-item-search`, `quest-picker`, `loan-form`, `service-form`, `vault-form`, `service-card`), `src/lib/item-conditions-siphon.ts` + cron mensuel `siphon-item-conditions` (conditions déjà en base), `scripts/siphon-item-conditions.ts`, proxy/CSP, actions almanax/resources, marché. Le « zéro DofusDude » est un chantier complet.
- **DofusDB** : encore cité dans ~53 fichiers `src/` (siphons, routes, seed, fallbacks). Le « 100 % local » n'est vrai que pour la recherche et la fiche Ressources.
- **Curation God jamais écrasée** : écrit dans le contrat, pas outillé ni vérifié sur tous les imports.
- **Preuve d'éjection** : les kill-switch n'existent que pour le catalogue objets/panoplies/recettes et la recherche.

### Couverture client mesurée (24/12/2026)

- **Racines client** : le client stable `3.8.4.9` expose **207 racines `data_assets_*dataroot`** ; l'outil privé en extrait **31 datasets** (30 racines + le scan `dungeon_maps`).
- **Extrait** : items 21 881, types 238, super-types 25, effets 899, caractéristiques 123, panoplies 961, recettes 4 768 ; monstres 5 205 grades / 274 races / 36 super-races ; sorts 17 702 / 35 553 niveaux / 6 574 états / 20 classes ; géographie 42 mondes / 10 super-zones / 70 zones / 590 sous-zones / 15 686 cartes ; donjons 207 + 844 salles ; quêtes 1 998 / 2 249 étapes / 15 729 objectifs / 44 catégories / 18 types ; succès 2 857 / 9 173 objectifs / 6 704 récompenses.
- **Présent dans le client, non extrait** : `almanaxcalendars` / `almanaxcategories` / `almanaxzodiacs`, `guildmissions` + `guildmission*` (8 racines), `npcs` / `npcmessages` / `npcactions` / `npcdialogskins`, `queststeprewards`, `infinitedream*` (6), `anomalies`, `breachbosses` / `breach*`, `worldevents*`, `dofusprogressions`, `appearances` (194), `titles` / `ornaments` / `preseticons` / `cardbackgrounds` / `emoticons`, `waypoints`, `jobs` / `skills`, `collectables`, `guildraids*`, `challenges`, `modsters`.
- **Personnages / images** : `Characters/Skins` 5 704 bundles / 891 Mo, `Characters/Bones` 9 349 bundles / 5,5 Go (squelettes 2D : `1-static`, `1-<classe>-static` 24 anims, `1-movement` 25 anims marche/course/nage 5 directions, `1-combat` 64 attaques + `1-<classe>-combat`, `1-metier`), `bodies` 116, `heads` 658, `breeds` 20 ; `Picto/Worldmaps` 1 296 textures / 553 Mo, `Map/Data` 564 bundles / 533 Mo, `Map/Textures/1x` 1 022 bundles / 1,4 Go (**1x seulement**, pas de 2x), `Picto/UI` (icônes Dofus, illustrations, documents). 1 081 objets ont un `appearance_id` sur 2 420 cosmétiques (surtout familiers / montiliers / montures).
- **Dettes mesurées** : `GameItem` bêta à 0 divergent / 0 manquant / 335 orphelins sur les champs audités, mais **écrit par `game-items-siphon` (DofusDB)** et non par le snapshot client ; passes auto A/B/C seulement ; Almanax toujours `api.dofusdu.de` (`resources-actions.ts`) ; conditions structurées DofusDude ; tuiles HD DofusDB (15 356 fichiers, ~2 Go, gitignorés) ; images via le proxy `/api/assets-dofus` (2 294 apparences monstres) ; 3 491 monstres + 192 donjons + 62 entrées guide Dofus = sous-ensembles éditoriaux ; 1 donjon divergent.
- **Module God « Données de jeu » (état)** : 5 onglets (Tableau, Outil client, Siphons DofusDB, Éditeurs, Outils locaux), 10 éditeurs, 12 datasets de veille, siphons DofusDB/Dofensive, bannière « veille des conditions » abandonnée, liens/champs externes (DofusDB, Dofensive, DPLN, Metamob), pages satellites (`/god/game-data/archimonstres` en doublon, `/god/quetes-dofus`, `/god/resources`, `/god/rush-sylvestre`), ~22 scripts `scripts/siphon-*` et ~22 JSON `public/game-data/*.json` legacy.

---

## 3. Lots

### Lot 0 bis — vérification du rattrapage (fait le 21/12/2026)
- **Bêta** : `Sceau des Charbosaures` #34720 servi en local (21/12) — pas la peine de relancer la passe ITEMS côté bêta.
- **Local** : 23 panoplies manquantes identifiées (liste §2) ; `GameItemSet` 1107 non vérifiable via endpoint public — à confirmer via God/DB bêta.
- **Reste** : cause exacte du manque de #34720 en local (preuve, pas hypothèse).

### Lot 1 — extraction locale (privée, hors dépôt, non versionnée)
- **1a — fait le 21/12/2026 (hors dépôt, non versionné)** : objets (21 881), panoplies (961), recettes (4 768), types (238), effets (899), caractéristiques (123) sur le client stable `3.8.4.9` ; lecture `fr.bin`, snapshots hashés, diff `NEW / MODIFIED / REMOVED`, seuils d'anomalie, sondes de format + sentinelles (`Sceau des Charbosaures` #34720, `Panoplie des Charbosaures` #1107, recette 34738), extraction incrémentale.
- **1b — fait le 23/12/2026 (hors dépôt, non versionné)** : 24 adaptateurs → 31 datasets (monstres, sorts, géographie, donjons + salles tactiques, quêtes, succès) ; `scripts/siphon-tactical-maps.py` remplacé côté privé ; commandes `maps` et `icons` ; snapshots `3.8.4.9` et `3.8.8.17`.
- Adaptable aux mises à jour Ankama : version client détectée, sondes par famille, sentinelles réelles, aucune suppression automatique ; outil **privé** hors dépôt, jamais commité ni copié dans le dépôt.
- Tests/fixtures de non-régression : `Puits des Ombrâmes` (donjon 210, carte de combat `246415364`, 12 `red` / 16 `blue`, `m_flags 69262589` = carte de combat dédiée) ; lecture `fr.bin` ; diff stable.
- Aucun code/donnée GPL, aucune donnée client redistribuée.

### Lot 2 — ingestion, snapshots & alertes (**fait le 23/12/2026**)
- Tâche locale planifiée sur le PC → snapshot NDJSON gz poussé vers la bêta (secret dédié, Zod, taille bornée, rate-limit ; aucun accès client depuis le VPS). ✅
- Réutiliser `GameDataChangeLog`, la file BullMQ ; aucune alerte sur un passage sans changement. ✅
- Alertes Discord God ciblées sur les vrais changements ou anomalie ; page God **Outil client** par version + badge « version client » ; rétention bornée (2 versions complètes, brouillons 7 j). ✅
- **Aucune écriture** dans `GameItem`, `GameQuest`, `MonsterStat`… : le réalignement reste le Lot 2 bis.

### Lot 2 ter — changelog Discord riche (fait le 23/12/2026, PR #1707 mergée, sans migration)
- **Components V2** (flag `IS_COMPONENTS_V2`) dans un salon dédié **`GAME_DATA_CHANGELOG_CHANNEL_ID`** (env `.env.beta`, zéro migration) : un post par transition de version, édité sur place par pagination partagée (boutons Précédent/Suivant + lien site + select de catégories). Édition pré-rendue stockée sur disque : `private_uploads/game-data/changelogs/<snapshotId>.json` (purge avec la rétention des snapshots ; verrou fichier par snapshot contre le double post worker/God ; retry worker limité au changelog si la publication Discord échoue ; édition du message via patch, 404 → nouveau message, échec transitoire → `FAILED` sans doublon).
- **12 catégories avec compteurs** : Tous, Équipements, Ressources, Panoplies, Cartes, Donjons, Monstres, Sorts, Quêtes, Succès, Géographie, Autres. Cartes : vignette (objets/monstres/sorts via `/api/assets-dofus/...`), titre + sous-titre (niveau · type · panoplie, sous-zone, donjon…), résumé des champs modifiés, **Anciens effets / Nouveaux effets** formatés depuis les définitions client (`effects`, `characteristics`), paliers de panoplies, cases de salles de donjon ; pied `SigilOS • date • DOFUS <version>`.
- **Filtrage du bruit** : seuls les champs utiles par dataset sont comparés (`name_id`/`description_id` changent en masse sans changer les libellés ; `grades.is_evolutive` sur 5 205 monstres, `drop_monster_ids`, etc. ignorés) ; plafonds **40 cartes/dataset**, **120/catégorie** + bandeau « +N autre(s) changement(s) non détaillé(s) — voir God ».
- **Publication automatique** à la clôture d'un snapshot avec vrais changements, **zéro anomalie** et salon configuré ; anomalie ou salon absent ⇒ brouillon pré-rendu + bouton **Publier le changelog** dans God (confirmation `allowAnomaly` explicite) ; re-publication = édition du message existant (`patchChannelMessage`), échec ⇒ statut `FAILED` + `lastError` borné.
- **Interactions `gd:`** lecture seule, **sans compte SigilOS requis** (comme `rr:`), rate-limitées : pages pré-rendues relues sur disque → réponse `UPDATE_MESSAGE` < 3 s. Limites Discord validées avant stockage/envoi : 40 composants max, 4 000 caractères de texte, 25 options de select, `custom_id` uniques ≤ 100 car.
- Preuves : `tests/unit/game-data-changelog-{discord,server,actions}.test.ts` (formatage effets, cartes, filtrage bruit, pagination/limites, fusion NDJSON gz, auto/patch/anomalie/sans salon, interactions gd:, RBAC) + intégration worker (échec changelog n'annule pas le snapshot journalisé).
- **Correctifs (23/12/2026)** : #1709 rendu multi-lignes des cartes + bouton « Mettre à jour le message » (`refresh`) ; #1710 regroupe les retraits massifs en une carte chiffrée par catégorie (> 8 retraits) et bloque automatiquement un diff inter-branches (release ↔ beta), publication manuelle avec confirmation explicite.

### Lot 2 bis — audit d'obsolescence et réalignement de la base
- **Phase 1 — audit lecture seule (fait le 23/12/2026, sans migration)** : `src/lib/game-data-audit.ts` (types + validation stricte du rapport) + `src/server/game-data-audit.ts` — 9 familles comparées au snapshot client de référence (dernier `COMPLETE` stable `release`, sinon le dernier) : `GameItem` (nom, niveau normalisé `0 = 1`, type, panoplie, prix PNJ, poids, signature des effets ; orphelins classés par type), `GameItemSet`, `GameEffect`, `GameCharacteristic`, `GameQuest` (suffixe d'homonymie ` (#id)` du siphon toléré), `Monster` + `MonsterStat`, `Dungeon`, `ClassSpellbook`, guide des Dofus (`DofusItem`/`DofusQuestEntry`). Lecture en flux des NDJSON gz, index léger des objets en mémoire (sans les effets bruts) et lignes `GameItem` lues par lots (curseur) pour ne jamais charger tous les payloads d'effets d'un coup ; autres tables petites lues avec sélection minimale. Dataset absent = refus explicite (pas de faux orphelins), verrou fichier anti-audits concurrents, rapport JSON borné dans `private_uploads/game-data/audits/latest.json` ; **aucune écriture dans les données de jeu**. Déclenchement : God ▸ Données de jeu ▸ Outil client (Lancer/Relancer l'audit, rapport par famille + échantillons + copie JSON) ou `POST /api/game-data/ingest/audit` (secret machine dédié, rate-limit 4/min). Les fichiers `src/data/*.json` (guides Rush, bonus…) sont hors données client et ne sont pas touchés.
- **Phase 2 — réalignement contrôlé (exécuté en bêta le 24/12/2026 pour A/B/C ; passe D manuelle restante)**
  - **Mesures de référence (rapport bêta 23/12/2026, snapshot stable `3.8.4.9`)** : après nettoyage de l'audit, objets **0 divergent / 0 manquant / 335 orphelins** classés par type ; panoplies **23 manquantes + 2 divergentes** ; effets **1 manquant** (les ids techniques ≤ 0 sont exclus du référentiel DofusDB) ; caractéristiques **0 manquante** (ids -1/0 techniques exclus) ; quêtes **20 manquantes + 34 divergentes** ; monstres **6 orphelins** (3 491 « manquants » = sous-ensemble éditorial `Monster`) ; donjons **11 orphelins + 1 divergent** (192 « manquants » = sous-ensemble éditorial `Dungeon`) ; guide Dofus **62 entrées curées** avec `dofusdbId` hors snapshot stable (+ 23 entrées sans `dofusdbId` comptées à part).
  - **Gardes préalables (bloquantes)** : sauvegarde/dump bêta avant toute écriture ; **neutraliser les écrivains concurrents** pendant la fenêtre : crons/workers `data-watch` (auto-sync `ITEMS`/`QUESTS` + `refreshItemSetsCore` + `refreshItemConditionsWatch`), `sync-monster-stats`, routes/workers `siphon-item-sets` / `siphon-item-conditions` et jobs `game-data-worker` ; aucune suppression automatique ; curation God prioritaire (jamais écraser `DofusItem`/`DofusQuest*`, `Monster`/`MonsterFamily`, `Dungeon` éditorial, ni `GameQuest.contentJson`/`contentHash`/`imageUrl` existants) ; journalisation `GameDataChangeLog` avant/après (`runId` dédié par passe) ; dry-run par défaut + `--apply`/bouton God explicite ; idempotence par hash/diff ; rollback = dump.
  - **Passe A — référentiels** : compléter `GameCharacteristic` (0 manquante réelle) et `GameEffect` (1 manquant) depuis les datasets client `characteristics`/`effects` (ids > 0 uniquement) en réutilisant le mapping du siphon (`name`/`keyword`/`asset`, `characteristic`, `isInPercent`, `category`, `characteristicOperator`, `isNegativeValue` depuis le gabarit) ; dry-run puis `createMany` des seuls ids manquants.
  - **Passe B — panoplies** : adapter `item_sets` client → `GameItemSet.tiers` normalisés (`resolveStatLineCode`/`normalizeItemSetTiers`, même format que `item-sets-siphon`), en ignorant et signalant les lignes non mappables (métadonnées/cosmétiques, ex. effet 146/2897) sans inventer de stat ; créer les 23 manquantes et corriger les 2 divergentes (pièces manquantes) après revue de leur détail.
  - **Passe C — quêtes** : adapter `quests` + `quest_categories` → `dofusDbId`, `name`, `levelMin`, `levelMax` ; gérer les collisions de `name` unique avec le suffixe ` (#id)` (règle `quest-siphon`) ; créer les 20 manquantes avec leur catégorie (`contentJson` laissé vide pour l'instant, à enrichir par un adaptateur `quest_steps`/`quest_objectives` en Lot 3), corriger les divergentes réelles (nom/niveaux uniquement — les catégories existantes ne sont pas réécrites) sans toucher au contenu ni à `imageUrl` ; journaliser. Les 34 « divergentes » initiales incluaient 31 homonymes suffixés (faux positifs, corrigés dans l'audit #1717), 3 vraies corrections appliquées.
  - **Passe D — objets / bestiaire / donjons / guide** : ne rien écrire pour les objets (0 écart réel après normalisation `0 = 1` ; 335 orphelins = rapport classé par type, décision séparée de l'utilisateur, aucune suppression) ; ne pas importer les 3 491 monstres ni 192 donjons « manquants » (sous-ensembles éditoriaux) ; vérifier manuellement 6 monstres orphelins, 11 donjons orphelins et corriger le 1 donjon divergent après contrôle ; les 62 entrées du guide Dofus hors snapshot stable restent en curation manuelle (aucun auto-update).
  - **Outil ops** : `scripts/reconcile-game-data.ts` via `game-reconcile [--apply] [a|b|c|all]` (passerelle ops bêta, dry-run par défaut, `ops-beta` monte `uploads-beta-data:/app/private_uploads` pour les snapshots + le verrou partagé), cœur partagé `src/server/game-data-reconcile.ts`, adaptateurs purs dans `src/lib/game-data-reconcile.ts` testés ; aucune suppression.
  - **Réconciliation automatique bêta (24/12/2026)** : à la clôture d'un snapshot **stable** (`environment !== "beta"`), **sans anomalie** et avec changements, le worker bêta exécute `maybeAutoReconcileClientSnapshot` (`src/server/game-data-auto-reconcile.ts`) → passes A/B/C en apply (mêmes gardes, verrou partagé, journal `GameDataChangeLog`), rafraîchit le rapport d'audit et notifie God (succès / partiel si refus / échec ou verrou occupé). **Jamais en prod** (`NEXT_PUBLIC_APP_URL`/`DOMAIN_NAME`/`SENTRY_ENVIRONMENT` doivent désigner la bêta), désactivable par `GAME_DATA_AUTO_RECONCILE=off` ; un échec auto n'invalide jamais le snapshot (journal + changelog conservés).
  - **Validation par passe** : ré-exécuter l'audit (God ou `POST /api/game-data/ingest/audit`) → compteurs de la famille ciblée à 0 (`missing`/`divergent`), autres familles non régressées ; relire `GameDataChangeLog` + diff avant/après ; chaque passe = PR dédiée avec dry-run chiffré et test de non-régression.
  - **Exécution bêta (24/12/2026)** : dump préalable `~/backups/sigilos-beta-2026-12-24-0053.dump` (11 Mo) ; fenêtre hors crons écrivains (`data-watch` dimanche 05:00 UTC, `sync-monster-stats` 03:45 UTC) ; dry-run complet OK puis `game-reconcile --apply a|b|c` : **A** 1 effet créé (#4078, 0 caractéristique) ; **B** 23 panoplies créées (effets non mappables ignorés/signalés : 146 sur #370, 2897 sur #507) + 2 mises à jour (#652 pièce 35058, #1125 pièces 34837/34840) ; **C** 20 quêtes créées (6 homonymes ` (#id)`) + 3 corrigées (#470 renommée « Un bon gros par vingt », #2551/#2552 `levelMax` 40 → 200) ; journal `GameDataChangeLog` par passe. **Audit final** : `missingInDb` 3 683 (uniquement sous-ensembles éditoriaux : 3 491 monstres + 192 donjons), `orphanInDb` 414 (335 objets, 6 monstres, 11 donjons, 62 guide Dofus), `divergent` 1 (1 donjon) ; **objets, panoplies, effets, caractéristiques, quêtes et grimoires à 0 manquant / 0 divergent**. Rollback = dump.
  - **Hors phase 2** : enrichissement complet des fiches/contenus de quêtes (Lot 3), Gouache (Lot 4), éjection DofusDB/Dofensive/DofusDude (Lot 5) ; le snapshot bêta `3.8.8.17` reste une préversion (anomalie 755 succès), pas une cible de réalignement.

### Lot 2 quater — réconciliation client des objets, recettes et du bestiaire (à faire)

> La « passe D manuelle » de la phase 2 ci-dessus ne concernait que les orphelins et le donjon divergent. Les passes ci-dessous sont les **prochaines écritures client** dans la réconciliation bêta.

- **Passe D — objets & recettes (prochaine)** :
  - Adaptateur pur `items` → `GameItem` : nom, niveau, description, `typeId`/`typeName`, `superTypeId`/`superTypeName`, catégorie (mêmes règles que `resolveMarketItemFamily`), prix PNJ, poids, panoplie, critères, `effects` + `nativeEffects` au format attendu par l'UI (`effectId`, `diceNum`, `diceSide`, `value`…), `dataHash`. Les flags `twoHanded` / `isLegendary` / `isSaleable` sont **mesurés champ par champ avant écriture** (le client ne les expose pas forcément directement).
  - Adaptateur `recipes` (4 768) → `GameItem.recipe` + `hasRecipe` à la forme `SiphonedRecipe` consommée par l'encyclopédie.
  - Passe `d` dans `game-reconcile` (dry-run par défaut, `--apply d`, verrou, journal `GameDataChangeLog`, aucune suppression, curation God préservée) : crée les objets absents d'une future stable, met à jour les divergents ; les 335 orphelins restent en décision manuelle.
  - Auto bêta : la passe D rejoint A/B/C dans `maybeAutoReconcileClientSnapshot` (snapshot stable, sans anomalie, bêta uniquement) + audit + notification God.
  - Audit étendu : famille `items` complétée (description, recettes, critères, flags) + famille `recipes`.
  - Neutraliser les écrivains DofusDB concurrents de `GameItem` sur la bêta (`data-watch` ITEMS, `game-items-siphon`, `fillMissingItemRecipesCore`).
  - Preuves : dry-run chiffré, tests adaptateurs + audit, dump bêta, `game-reconcile --apply d`, audit 0 divergent, sentinelles #34719 / #34720 / recette #44, contrôle visuel Ressources + variantes, CI verte. **Sans migration.**
  - Hors passe D (assumé) : conditions structurées DofusDude (Lot 5), obtention/drops (Lot 3, nécessiterait un stockage + migration), icônes client (lot images), prod (manuelle).
- **Passe E — bestiaire / fiches mobs** :
  - Source client : `monsters` (5 205 grades, 274 races, 36 super-races, stats, résistances, sorts, drops, sous-zones), `spells` / `spell_levels`, `achievements`.
  - Cible : `MonsterStat` (grades, résistances, sorts au format `apCost`/`effects` attendu par l'UI, drops, sous-zones) à la place de DofusDB/Dofensive ; enrichir `Monster` / `MonsterFamily` existants (niveau, famille, image, nom) **sans créer les 3 491 fiches manquantes** (décision produit/SEO) ; `Dungeon` (192 manquants, 1 divergent) reste éditorial et à part.
  - Contrôle visuel obligatoire sur une fiche boss (ex. Bouftou Royal #147) avant de couper Dofensive (`sync-monster-stats`).
- **Lots suivants (parking ordonné)** : F1 quêtes complètes (`queststeprewards`, dialogues `npcmessages`/`npcactions`, `contentJson` client) ; F2 Almanax (`almanax*` → sortir DofusDude) ; F3 missions de guilde (`guildmission*` → remplacer le script) ; F4 PNJ (6 494 noms, pas de portraits ; `npcs`/`npcmessages`/`npcactions` dispo) ; F5 Songes (`infinitedream*`), anomalies/breach, `guildraids*` ; F6 `dofusprogressions` / Dofusdex ; F7 icônes client ; F8 tuiles HD (moteur de rendu des cartes depuis `Map/Data` + `Map/Textures/1x` + `Picto/Worldmaps`) ; F9 éjection providers + prod.
- **Nettoyage du module God « Données de jeu »** :
  - **Cible** : 3 sections — **Synchro client** (version, snapshots, anomalies, changelog Discord, audit, journal, état des passes, réconciliation), **Curation God** (les éditeurs réellement utilisés, un seul ouvert à la fois, sans champs/liens externes), **Outils** (import/export, maintenance utile).
  - **Vague 1 — UI maintenant, sans migration** : retirer la veille conditions abandonnée, la veille classes, les 12 datasets de veille et panneaux morts ; parquer les siphons DofusDB encore utiles dans un onglet « Legacy » étiqueté ; retirer les champs et liens externes des éditeurs (DofusDB, Dofensive, DPLN, Metamob) et rediriger `/god/game-data/archimonstres` vers l'éditeur Archis & Boss.
  - **Vague 2 — couper les écrivains** quand les passes client les remplacent : `data-watch` (ITEMS/QUESTS), `siphon-item-sets`, `siphon-item-conditions`, `sync-monster-stats`, `class-watch`, `siphon-monster-assets`, `sync-dofensive-maps`, `bounty-siphon`.
  - **Vague 3 — purge code & fichiers (accord explicite)** : composants/actions/routes/workers inutilisés, `public/game-data/*.json` legacy, doublons `src/data/`, scripts `siphon-*` remplacés par `client-siphon`, tests associés ; colonnes `dofusdbId`/`dofusdbUrl`/`dofensiveUrl`/… plus tard via migration. Chaque suppression vérifiée par `git grep` (aucun pointeur mort).
  - Aucune suppression de données DB ni migration dans la vague 1 ; `docs/MAINTENANCE.md` mis à jour au moment où les crons sont coupés.

### Lot 3 — fiches encyclopédie
- Recherche 100 % locale (variantes comprises) branchée sur le catalogue à jour.
- Fiche item complète : effets, panoplie + paliers, recette locale, obtention (monstres/taux/zones/quêtes/succès), utilisation, liens internes (monstres, quêtes, donjons).
- Brancher `src/lib/ressources/encyclopedia-display.ts` (blocs vides masqués, taux, critères, chips).
- Supprimer les libellés/replis réseau incompatibles avec la souveraineté.

### Lot 4 — refonte des 6 onglets Ressources en DA Gouache
- Refonte complète (pas une retouche) une fois les données locales disponibles : Almanax, Actualités, Encyclopédie, Créateurs, Liens & Outils, Guides.
- DA Gouache (`da-wakfu`), clair/sombre, FR/EN, vérifications 390/768/1024/1440, aucun débordement.

### Lot 5 — preuve d'éjection des providers
- Tests avec `GAME_DATA_PROVIDER_DOFUSDB=off`, `GAME_DATA_PROVIDER_DOFENSIVE=off` et sans DofusDude.
- Remplacer les usages DofusDude restants : conditions d'équipement (déjà en base `GameItem.conditions` → source client), pickers Services, `/api/dofusdude/search`, repli de `/api/dofusdb/search`, images/proxy, almanax/resources.
- L'UI et les fiches restent fonctionnelles ; tout ce qui dépend encore d'un provider externe est listé et documenté comme reste.

---

## 4. Décisions et garde-fous

- **D-STATIC-UI** : aucune dépendance DofusDude à l'exécution ni dans les scripts.
- **Curation God** : outiller un verrou « ne jamais écraser une ligne curée » et le vérifier sur tous les imports.
- **Images** : rester dans la chaîne locale existante (`/api/assets-dofus`, `ASSETS_WEBP`, souveraineté images S1→S2).
- **Périmètre placements** : voir §5 ; ne pas mélanger avec les lots 0–5.
- **Décisions actées (24/12/2026)** : source client primaire ; auto bêta seulement, prod manuelle ; aucune suppression de données ni migration sans accord explicite ; conditions = DofusDude jusqu'au Lot 5 ; obtention/drops = Lot 3 ; 335 orphelins objets, 3 491 monstres et 192 donjons restent éditoriaux ; **rendus de classes / skinator = parking** (socle → catalogue objet → skin → UI) ; **module God « Données de jeu » = 3 sections, nettoyage en 3 vagues**.
- **Décisions ouvertes** : créer ou non les 3 491 fiches monstres manquantes (produit/SEO) ? supprimer les colonnes `dofusdbId`/`dofusdbUrl`/`dofensiveUrl`/… (migration) ? priorité du skinator face au tooling ? ; trancher le remplacement DofusDude (client vs snapshot) avant le lot 5.

---

## 5. Placements de donjons — hors lots 0–5 (parking cadré)

- **Acquis mesurés** : le client contient les cartes de combat de donjon avec grille/cases (`cellsData` : `mov`, `los`, `red`, `blue`, `visible`, voisins ; `m_flags 69262589` = carte de combat dédiée). Exemple prouvé : Puits des Ombrâmes (donjon 210, carte `246415364`, 12 `red` / 16 `blue`). Les **placements extérieurs** ne sont pas exposés par le client (fournis par le serveur, `FightMapInformationResponse`) : à exclure du périmètre client seul.
- **Décision du fil courant** : **générateur + alertes God d'abord**, puis **sélection d'équipe** dans un second temps.
- **À faire** :
  1. Extraire cartes/cases/pools dans l'outil client (Lot 1) ;
  2. `src/lib/dungeons/placements.ts` : règles communautaires 2022/2025 versionnées, statut **« déduit » vs « vérifié »** (boss sur case la plus haute, 3 PO → 2 PO → 1 PO à égalité plus petit ID, vagues, exception La Déchireuse) ;
  3. **Calibrage obligatoire** contre captures avant tout affichage « vérifié » ;
  4. Alertes God si carte, grille, pool ou règle change ; page God par donjon ;
  5. Plus tard : historique par personnage, priorité, majorité, égalité = plus éloigné du placement 1.
- Les prototypes de la session 8 sont abandonnés et supprimés (dossier temporaire déjà nettoyé).

---

## 6. Références

- `src/lib/game-data-providers.ts`, `src/lib/game-items-siphon.ts`, `src/lib/item-sets-siphon.ts`, `src/lib/game-data-changelog.ts`, `src/lib/queue/game-data-queue.ts`.
- `src/app/api/dofusdb/{search,items,recipes}/route.ts`, `src/app/api/cron/data-watch/route.ts`, `src/workers/game-data-worker.ts`.
- `src/components/ressources/ItemSearchPanel.tsx`, `src/lib/ressources/encyclopedia-display.ts`, `src/components/ressources/ResourcesTabs.tsx`.
- `src/server/actions/dofus-variants-actions.ts`, `src/lib/dofusdude-client.ts`, `src/lib/item-conditions-siphon.ts`.
- `scripts/siphon-*.py`, `scripts/siphon-tactical-maps.py`, `docs/MAINTENANCE.md`.
- `docs/plans/PLAN-RENDUS-PERSONNAGES.md` (rendus de classes / skinator, parking) ; `src/components/admin/GameDataInterface.tsx` (module God à nettoyer).
