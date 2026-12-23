# Plan — Défis PvM de guilde (rangs 76)

> Source unique du chantier. L'ordre et l'état vivent dans `docs/ROADMAP.md` (rang 76).
> **Dernière MàJ** : 23/12/2026 · Lot 1 livré (socle custom + éditeur staff + liste directe + DJ + retrait God).

## Décisions actées

- **Défis par guilde** : `Defi.guildId` (FK `GuildConfig.id`, `onDelete: Cascade`), `Defi.criteria` (JSON borné),
  `Defi.iconUrl`. Les défis quittent la base globale God ; **le Mode Titan reste global et géré dans God**.
- **Migration additive** `20270212000000_add_guild_defis` : ajoute les colonnes, copie chaque défi global
  existant dans **chaque** guilde (`id = legacy_<guildId>_<defiId>`, slug suffixé), remappe `UserDefiProgress`
  et `DjSearchPost` vers la copie de leur guilde. Les originaux restent en base (`guildId NULL`) mais ne sont
  jamais listés (filet de sécurité, aucune suppression).
- **RBAC** : `challenges:manage` (mappée au module `succes`) ouvre l'éditeur staff ; la lecture reste portée par
  `success:view`, le picker DJ accepte `success:view` ou `game:operations` (`canViewFinder`). Les permissions
  fines des preuves (`challenges:view`, `challenges:submit`, `challenges:validate`) arrivent avec le lot 2.
- **Une seule source de vérité pour les critères** : `src/lib/defi-criteria.ts` (Zod borné, partagé
  client/serveur/affichage) et `src/lib/defi-form.ts` (écriture + fenêtre d'événement). Presets :
  `src/lib/defi-presets.ts`.
- **Liste membre directe** : l'onglet Défi affiche toutes les cartes sans recherche ni filtre préalable,
  sélectionne le premier défi et détaille critères, progression et entraide. Le mode Défi du DJ liste aussi
  directement les défis de la guilde.
- **God nettoyé** : `DefiManager` et `defi-admin-actions` supprimés ; `searchMonstersForDefi` (encore utilisé par
  l'éditeur Rush) migre dans `defi-actions` avec garde d'authentification. La table `Defi` quitte l'allowlist
  `scripts/sql/agent-ro.sql` (table devenue rattachée à une guilde).

## Lot 1 — Socle custom (livré 23/12/2026, branche `feat/defis-pvm`)

- Schéma + migration additive + copie/remap legacy.
- Critères PvM structurés : `targetType` (`DUNGEON`/`MULTI_DUNGEON`/`MONSTER`/`FREE`), donjons + succès,
  bestiaire, taille de groupe (butin) 1–8, classes requises/interdites/mono-classe/composition, cap de niveau
  1–200, tours max 1–99 + portée (donjon entier / salle du boss), items & panoplies, textes libres
  (conditions, stratégie, stuff recommandé, notes, classes recommandées).
- Presets staff : One-Turn/Blitz T1, Speedrun/Boss Rush, No-Meta, Mono-Classe, Cap de niveau, No-Stuff/Low-Cost,
  Pacifiste, Roulette des challenges, Grand Chelem, Délock Unique, Ordre Inversé, Duo Improbable, Escorte,
  Escalade de Butin, Relais de Guilde, Groupe 8 Zone 200/THL.
- Actions serveur : lecture cloisonnée `guildId`, toggle de progression rate-limité, CRUD staff avec
  `challenges:manage` + Zod + rate-limit + garde d'état dans `WHERE` (`updateMany`/`deleteMany`) + audit
  (`DEFI_CREATED`/`DEFI_UPDATED`/`DEFI_DELETED`) + interdiction de supprimer un défi référencé par un post DJ.
- Posts DJ : `defiId` validé contre la guilde à la création, clôture idempotente cloisonnée à la guilde.
- UI : `SuccesDefiTab` refondu (liste directe, détail critères, entraide, contrôles staff), `DefiEditorModal`
  (catalogue donjons/succès, recherche monstres, recherche items/panoplies, presets), `DjPostCreateModal` mode
  Défi en liste directe.
- Tests : `tests/unit/defi-pvm.test.ts` (critères, presets, formulaire, isolation/RBAC/source unique/migration).

**Reste ops lot 1** : appliquer la migration en bêta (accord humain requis pour le déploiement), commencer par
`npx prisma migrate deploy` local (fait), vérifier l'activation du module `succes` et attribuer
`challenges:manage` aux rôles staff concernés.

## Lot 2 — Preuves d'équipe, validation et récompenses (à cadrer / implémenter)

- Modèle preuve : capture obligatoire + clip vidéo optionnel + nombre de tours constaté + coéquipiers (1–8)
  sélectionnés dans les profils actifs de la guilde ; bornes Zod, stockage media protégé, hash anti-doublon.
- RBAC fin : `challenges:view`, `challenges:submit`, `challenges:validate` (en plus de `challenges:manage`),
  mappées au module `succes` ; fail-closed page + action.
- Workflow : brouillon → soumise → validée/refusée motivée ; notifications staff/membre ; historique.
- Attribution à **toute l'équipe** : `UserDefiProgress` (`source: "GROUP"`) pour chaque coéquipier, points de
  défi (mensuels/à vie) + badges automatiques via le moteur existant `badge-triggers`.
- Embedded Discord : embed de publication du défi et embed de validation (image, critères clés, équipe).

## Lot 3 — Ladder & Hall of Fame

- Onglet Ladder « Défis PvM » : classement guilde par points validés, détail par défi.
- Hall of Fame **par défi** : premiers validateurs / équipes, date, preuve (lien, visibilité par guilde).
- MVP mensuel et points de défi ; articulation avec les points de succès existants sans double comptage.

## Lot 4 — Discord & rappels

- Canal d'inscription défi configurable par guilde (texte / forum / tag comme les autres modules), avec
  publication et mise à jour du post d'inscription.
- Rappels AFK et rappel « départ dans X minutes » (cron + dispatcher existants), stand-by respecté.
- Alertes de fin de défi proche (période bornée) sans spam.

## Lot 5 — Finitions

- Roulette des challenges tirée côté serveur (défi aléatoire vérifiable), statistiques de participation par défi,
  export/import de défis entre guildes (copie sans identifiants), et retours d'usage terrain.

## Garde-fous

- Isolation `guildId` résolue côté serveur sur **toute** lecture/écriture ; les originaux `guildId NULL` ne sont
  jamais exposés.
- Aucune suppression de données historiques par migration : copie/remap uniquement.
- Rate-limit Redis/DB sur toute mutation ; audit des écritures staff ; jamais de `console.log`.
- Critères et verdicts bornés par Zod ; une donnée JSON abîmée retombe sur des critères vides en lecture.
