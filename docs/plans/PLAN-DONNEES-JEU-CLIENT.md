# 🎮 Données de jeu — client Dofus primaire, fiches & Ressources

> **Statut** : référence du chantier (mesures, décisions, lots). L'ordre et les rangs vivent dans `docs/ROADMAP.md` (rangs 31 et 70).
> **Dernière mesure** : 21/12/2026, `dev` `57d39cb73`, client stable local `3.8.4.9` (beta `3.8.8.17`).
> **Périmètre** : pipeline de données de jeu, fiches encyclopédie, refonte des 6 onglets Ressources, preuve d'éjection des providers. Les **placements de donjons** sont cadrés en §5 (hors lots 0–5). L'extraction du client est **privée et hors dépôt** (jamais commitée).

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

---

## 3. Lots

### Lot 0 bis — vérification du rattrapage (fait le 21/12/2026)
- **Bêta** : `Sceau des Charbosaures` #34720 servi en local (21/12) — pas la peine de relancer la passe ITEMS côté bêta.
- **Local** : 23 panoplies manquantes identifiées (liste §2) ; `GameItemSet` 1107 non vérifiable via endpoint public — à confirmer via God/DB bêta.
- **Reste** : cause exacte du manque de #34720 en local (preuve, pas hypothèse).

### Lot 1 — extraction locale (privée, hors dépôt, non versionnée)
- **1a — fait le 21/12/2026 (hors dépôt, non versionné)** : objets (21 881), panoplies (961), recettes (4 768), types (238), effets (899), caractéristiques (123) sur le client stable `3.8.4.9` ; lecture `fr.bin`, snapshots hashés, diff `NEW / MODIFIED / REMOVED`, seuils d'anomalie, sondes de format + sentinelles (`Sceau des Charbosaures` #34720, `Panoplie des Charbosaures` #1107, recette 34738), extraction incrémentale.
- **1b — prochain lot (hors dépôt)** : monstres (grades, sorts, résistances, initiative, drops), sorts, donjons/boss, quêtes/succès, sous-zones/cartes, icônes ; `scripts/siphon-tactical-maps.py` remplacé côté privé ; les 7 autres scripts UnityPy restent dans le dépôt tant qu'utiles, migration progressive hors dépôt.
- Adaptable aux mises à jour Ankama : version client détectée, sondes par famille, sentinelles réelles, aucune suppression automatique ; outil **privé** hors dépôt, jamais commité ni copié dans le dépôt.
- Tests/fixtures de non-régression : `Puits des Ombrâmes` (donjon 210, carte de combat `246415364`, 12 `red` / 16 `blue`, `m_flags 69262589` = carte de combat dédiée) ; lecture `fr.bin` ; diff stable.
- Aucun code/donnée GPL, aucune donnée client redistribuée.

### Lot 2 — ingestion, snapshots & alertes
- Tâche locale planifiée sur le PC → snapshot/diff poussé vers la bêta (secret dédié, Zod, taille bornée, rate-limit ; aucun accès client depuis le VPS).
- Réutiliser `GameDataChangeLog`, la file BullMQ et `data-watch` ; aucune alerte sur un passage sans changement.
- Alertes Discord God ciblées sur les vrais changements ; page God par version/patch + badge « version client » ; rétention bornée des snapshots/diffs.

### Lot 2 bis — audit d'obsolescence et réalignement de la base
- Inventaire par dataset (source, fraîcheur, hash, volume) : `GameItem`/`GameItemSet` (26/10), `GameQuest` (08/10), `GameEffect`/`GameCharacteristic`, `ClassSpellbook`, `MonsterStat`/`Dungeon` (16/12), `DofusItem`/`DofusQuest*`, `src/data/*.json`.
- Rapport d'écarts **lecture seule** base vs snapshot client (manquants, divergents, obsolètes, orphelins) ; **aucune écriture avant ce rapport**.
- Réconciliation contrôlée dataset par dataset (objets/panoplies/recettes/effets → monstres/boss/donjons → quêtes/succès → ressources/encyclopédie) : curation God prioritaire jamais écrasée, `GameDataChangeLog` avant/après, DofusDB/Dofensive/DofusDude en replis désactivables, aucune suppression automatique.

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
- **Décisions ouvertes** : aucun blocage pour les lots 0 bis à 2 bis ; trancher le remplacement DofusDude (client vs snapshot) avant le lot 5.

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
