# 🎮 Données de jeu — client Dofus primaire, fiches & Ressources

> **Statut** : référence du chantier (mesures, décisions, lots). L'ordre et les rangs vivent dans `docs/ROADMAP.md` (rangs 31 et 70).
> **Dernière mesure** : 21/12/2026, `dev` `5cee8e2e0`, client stable local `3.8.4.9`.
> **Périmètre** : pipeline de données de jeu, fiches encyclopédie, refonte des 6 onglets Ressources, preuve d'éjection des providers. Les **placements de donjons** sont cadrés en §5 (hors lots 0–5).

---

## 1. Objectif et principes

1. **Client Dofus local = source primaire** (objets, panoplies, recettes, effets, monstres, sorts, donjons, quêtes, succès, icônes), lu par une tâche locale planifiée sur le PC. **Le VPS n'accède jamais au client.**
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

### Constats
- **Sceau des Charbosaures #34720** et les **23 panoplies manquantes** : mécanismes de rattrapage livrés, **résultat non confirmé en base bêta** (passe complète ITEMS à relancer / vérifier). La cause exacte de l'objet manquant n'est pas mesurée en base.
- **Recherche/fiche Ressources** : `/api/dofusdb/search` est local d'abord (aucun repli réseau si la base répond) ; `ItemSearchPanel` affiche déjà recette/panoplie/conditions/vendabilité et appelle `/api/dofusdb/recipes/[id]`. Il manque l'**obtention** (monstres, taux, zones, quêtes, succès), l'**utilisation**, les **paliers de panoplie**, les liens vers monstres/quêtes ; le texte « Voir la fiche DofusDB pour l'obtention » subsiste. `src/lib/ressources/encyclopedia-display.ts` n'est branché que partiellement.
- **Recherche de variantes** (`src/server/actions/dofus-variants-actions.ts`) : déjà 100 % locale sur `GameItem`, mais dépend d'un catalogue à jour (d'où l'invisibilité des nouveautés tant que la passe complète n'est pas rattrapée).
- **Refonte des 6 onglets Ressources** (Almanax, Actualités, Encyclopédie, Créateurs, Liens & Outils, Guides) en DA Gouache : **pas commencée**.
- **Outillage** : `tools/` absent ; `scripts/siphon-tactical-maps.py` est **périmé** pour `3.8.4.9` (il cherche `mapData.cellsData` et `mappositionroot` alors que `cellsData` est à la racine et les positions dans `mapsinformationdataroot`).
- **8 scripts Python utilisent encore UnityPy** : `siphon-achievements.py`, `siphon-dofusdex.py`, `siphon-guild-missions.py`, `siphon-mapmonde-client.py`, `siphon-npcs-client.py`, `siphon-quest-prerequisites.py`, `siphon-tactical-maps.py`, `siphon-unity-bestiary.py`. La réserve initiale n'en citait que 5 : les migrer tous vers l'outil unique.
- **DofusDude encore très présent** : `src/lib/dofusdude-client.ts` (API items + quêtes), `/api/dofusdude/search`, repli de `/api/dofusdb/search`, pickers Services (`dofus-item-search`, `quest-picker`, `loan-form`, `service-form`, `vault-form`, `service-card`), `src/lib/item-conditions-siphon.ts` + cron mensuel `siphon-item-conditions` (conditions déjà en base), `scripts/siphon-item-conditions.ts`, proxy/CSP, actions almanax/resources, marché. Le « zéro DofusDude » est un chantier complet.
- **DofusDB** : encore cité dans ~53 fichiers `src/` (siphons, routes, seed, fallbacks). Le « 100 % local » n'est vrai que pour la recherche et la fiche Ressources.
- **Curation God jamais écrasée** : écrit dans le contrat, pas outillé ni vérifié sur tous les imports.
- **Preuve d'éjection** : les kill-switch n'existent que pour le catalogue objets/panoplies/recettes et la recherche.

---

## 3. Lots

### Lot 0 bis — vérification du rattrapage
- Relancer une passe **complète** ITEMS (Tableau God) puis confirmer `Sceau des Charbosaures` #34720 en bêta.
- Vérifier les 23 panoplies au prochain `data-watch` (ou `GET /api/cron/siphon-item-sets?apply=1`).
- Mesurer en base la cause de l'objet manquant (documenter la preuve, pas une hypothèse).

### Lot 1 — `tools/client-siphon/`
- Outil unique versionné (UnityPy + `Content/I18n/fr.bin`), CLI `status`, `extract`, `diff`, `publish`.
- Sorties normalisées + hash + snapshots versionnés + diff `NEW / MODIFIED / REMOVED`.
- Extractions : items, panoplies, recettes, types/effets, monstres (grades, sorts, résistances, initiative, drops), sorts, donjons/boss, quêtes/succès, sous-zones/maps (si retenu), icônes.
- Remplacer `scripts/siphon-tactical-maps.py` et migrer progressivement les 7 autres scripts UnityPy listés en §2.
- Tests/fixtures de non-régression : `Puits des Ombrâmes` (donjon 210, carte de combat `246415364`, 12 `red` / 16 `blue`, `m_flags 69262589` = carte de combat dédiée) ; lecture `fr.bin` ; diff stable.
- Ne pas embarquer de code/donnée GPL.

### Lot 2 — ingestion, snapshots & alertes
- Tâche locale planifiée sur le PC → snapshot/diff poussé vers la bêta (secret dédié, Zod, taille bornée, rate-limit ; aucun accès client depuis le VPS).
- Réutiliser `GameDataChangeLog`, la file BullMQ et `data-watch` ; aucune alerte sur un passage sans changement.
- Alertes Discord God ciblées sur les vrais changements ; page God par version/patch + badge « version client » ; rétention bornée des snapshots/diffs.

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
- **Décisions ouvertes** : aucun blocage pour les lots 0 bis à 2 ; trancher le remplacement DofusDude (client vs snapshot) avant le lot 5.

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
