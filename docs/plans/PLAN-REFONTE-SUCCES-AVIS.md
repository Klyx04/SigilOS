# Plan — Refonte Succès & Avis, Encyclopédie, Défis de Guilde (4 lots)

> Source unique du chantier. Statut et ordre : `docs/ROADMAP.md` (rang 20 + rang 76).
> Décisions actées le 27/12/2026. Dernière MàJ : 27/12/2026.

## Décisions

- **3 modules** : `succes` (existant, sidebar **Succès**, titre **Succès & Avis**), `encyclopedie` (nouveau, sidebar Outils), `defis` (nouveau, sidebar Progression).
- **Backfill** : les guildes avec `succes = true` reçoivent `encyclopedie = true` et `defis = true` (migration additive).
- **RBAC** : `success:view` pour Succès + voir/cocher Défis ; `challenges:manage` (ou admin) pour éditer les défis ; Encyclopédie ouverte aux membres connectés quand le module est actif (coches perso gardées par `success:view`).
- **Je cherche** : recherche active **sans expiration** (décision du 27/12/2026, remplace le TTL 30 jours : colonne `expiresAt` non nullable conservée avec sentinelle `9999-12-31`, lectures sans filtre TTL, zéro migration ; validation du succès ou re-clic retire la recherche).
- **Défis** : palmarès simple sur `UserDefiProgress` + badges DEFI existants ; preuves / Hall of Fame complet renvoyés à `PLAN-DEFIS-PVM.md` lots 2-3.
- **Option posts DJ** : confirmation dashboard si le candidat a déjà validé un succès visé, pastilles sur les participants, champ Discord « Déjà validés ».

## Lot 1 — Fusion Succès & Avis (livré)

- Migration additive `20270215000000_add_succes_seeks` : `DungeonAchievementSeek`, `BountySeek` (unicité profil/cible, index TTL).
- Règles pures `src/lib/succes-social.ts` : sentinelle sans expiration, `isSeekActive`, `computeCommonMissingAchievements`, filtres des membres (état + classe).
- Actions `src/server/actions/succes-social-actions.ts` : `toggleAchievementSeek`, `toggleBountySeek`, `getDungeonGuildSummary`, `getAchievementMembers`, `getBountyGuildSummary`, `getBountyMembers`, `getSuccesGuildMembers`, `compareGuildMembersMissingAchievements` (auth, RBAC, Zod, rate-limit, isolation `guildId`).
- Écrans : `SuccesAvisClient` (onglets Donjons / Avis, bascule Moi | Guilde, liste unique, ligne compacte, toggle Je cherche, tiroir membres lazy, comparateur de groupe), `SuccesAvisTracker`, `SuccesMemberDrawer`, `CompareGroupModal`. Suppression de `SuccesClient`, `SuccesTracker`, `SuccesDirectory`, `SuccesAvisDirectory`.
- Redirections serveur des anciens `?view=…` dans `/succes/page.tsx`.

## Lot 2 — Encyclopédie + Défis de Guilde (livré)

- Migration additive `20270216000000_add_encyclopedie_defis_modules` : `GuildModules.encyclopedie`, `GuildModules.defis` (backfill depuis `succes`), `Defi.isOfficial` (backfill `legacy_%`).
- Modules : clés `encyclopedie` / `defis` (module-types, module-actions, module-catalog, permissions, user-actions `canViewEncyclopedie` / `canViewDefis`, God, admin modules, sidebar).
- `/dashboard/[guildId]/encyclopedie` : onglets Boss / Avis / Anomalies / Titans / Raids / Monstres ; `EncyclopedieClient` ; liens `dungeonFicheHref` / `monsterFicheHref` / worldmap / overlay mis à jour.
- `/dashboard/[guildId]/defis` : `SuccesDefiTab` enrichi (filtre Officiels / Défis de la guilde, badges, visuel cadré, barre d'action compacte, palmarès), deep link `defiId` vers Donjons & Quêtes, `isOfficial` dans les actions.
- RBAC : `challenges:manage` + admin pour éditer ; `success:view` pour voir/cocher.

## Lot 3 — DA Gouache Wakfu (livré)

- Racines `DA_DASHBOARD_SCOPE` + `da-portal` ; en-têtes `gouache` + scènes (`overlays-donjon.webp`, `dofusdex-sanctuaire.webp`, `communaute-camp.webp`).
- Bloc CSS `.da-succes-*`, `.da-encyclo-*`, `.da-defis-*` dans `src/app/da-wakfu.css` (tokens `--da-*` uniquement, rayons ≤ 12 px).
- Actions utilitaires regroupées (`SuccesHeaderActions` → `da-succes-utils`).
- Vérifs : `da-wakfu.test.ts` + verrou `succes-gouache.test.ts` ; responsive 390/768/1024/1440 (structure intrinsèque, `min-h-11`, `w-[min(…)]`).

## Lot 4 — Option posts DJ : succès déjà validés (livré)

- Règles pures `src/lib/dj-post-achievement-fit.ts` (`extractDjPostAchievementTargets`, `summarizeTargetFit`, `findOwnedWantedAchievements`, `formatOwnerLinesForEmbed`).
- Action lecture `getDjPostAchievementFit` (garde `canViewFinder`, rate-limit, isolation guilde).
- `DjPostDetailModal` : pastilles par participant/créateur, confirmation avant candidature si succès déjà validés (post simple + multi).
- Embeds Discord (`buildPostEmbed`, `buildMultiPostEmbeds`) : champ « Déjà validés » borné.

## Retours bêta du 27/12/2026 — Lot A (livré)

- **Butin iso DofusDB** : `buildMonsterFromSnapshot` fusionne `drops` + `global_drops` (dédup par `object_id`, première occurrence, champs snake_case, cap 120, `dropsUnavailable` si les deux vides) ⇒ 2 821 monstres récupèrent leur butin (Gargandyas 6 objets, Zuhul 82 lignes, Bouftou 2). Passe E à rejouer en bêta.
- **Titans** : `SuccesTitanTab` consomme `buildBossFicheTabs({ entity: "titan" })` + onglet **Butin** (grille + modale taux par palier).
- **Images** : badges locaux des 27 challenges préservés par `siphonChallengeDetails` et préférés au proxy sombre `img/challenges` (succès « grisés ») ; proxy `/api/assets-dofus/monsters/{id}` → fallback `gfxId` (unity-bestiary) vers `<gfx>.sprite.webp` puis assets 2x dépôt ; 6 visuels client 2x extraits (Fardeau 2664, Amertume 2673, Colère 2647, Tiama 2678, Zuhul 2694, Gargandyas 2513) ; cron `siphon-monster-assets` résout aussi les lignes `Monster` Passe E.
- **Carte Zuhul/Gargandyas** : `client_siphon/adapters/dungeon_maps.py` v3 apparie les cartes de combat jumelles par `(subAreaId, name)` quand la position diffère (`0,0`) ; snapshot 3.8.4.9 repoussé (1 214 salles ; Zuhul 243013122, Gargandyas 237241609).
- **Fiche boss** : `dofusQuestTargetHref` (`?entry=<id>`), `DofusDetailPage` + `DofusFicheTrame.focusEntryId` déplient et font défiler jusqu'à la quête ; `SuccesBossQuests` ouvre un tiroir compact avec recherche pour « Voir qui l'a ».
- **Recherche active** : filtre de classe dans `SuccesMemberDrawer` (Zod `classe`, `filterMembersByClass` serveur) ; « Je cherche » **sans expiration** (sentinelle `9999-12-31`, lectures sans filtre TTL, zéro migration).

## Retours bêta du 27/12/2026 — Lot B (livré)

- **Onglet Raids dans Succès & Avis** : catalogue pur `src/lib/raid-achievements.ts` dérivé du client (catégorie Raid 208) — 2 raids (Sanctuaire des Jardins éternels, Gouffre du Gigalodon), **8 groupes de succès** et **22 objectifs granulaires cochables** (19 monstres + Exploration ×2 + Sel), regroupés visuellement par succès.
- **Persistance sans migration** : `src/server/raid-achievements.ts` matérialise de façon idempotente 2 `Dungeon` (`isRaidBoss = true`, ids `raid-*`), 22 `Challenge` et 22 `DungeonAchievement` (ids déterministes `raid-ach-9044-8278`… / `raid-ach-9043` pour Exploration) ; `getRaidAchievements` (auth + `canViewSucces`) les lit, `toggleAchievementCompleted`/`toggleDungeonAchievements` valident la cible de raid granulaire et garantissent les lignes avant écriture.
- **Donjons** : `getDungeonsWithAchievements` exclut les lignes synthétiques Raids ; `SuccesAvisClient` filtre sur la donnée (`Donjons` = ni anomalie ni raid ; `Anomalies` = `isAnomalyBoss` ; `Raids` = `isRaidBoss` + `?onglet=raids`) ; chaque monstre objectif a sa coche simple, son sprite réel (`/api/assets-dofus/monsters/<id>`) et le libellé du succès parent ; visuels de raid = sprites réels du client (Reine Écarlate 2601, Willorque 2635) et icône d'onglet locale `crossedSwords.png` (jamais d'illustration IA ni de picto générique).

## Retours bêta du 27/12/2026 — Lot C (livré)

- **Simulateur tactique V2** (`SpellRangeGrid`, dashboard + overlay `compact`) : la peinture obstacle/trou bloque désormais la portée partout (y compris grille libre) et la grille libre rend réellement les obstacles peints (prismes) et les trous (puits) — fin du « ça marche à moitié ».
- **Rendu** : palette sable/pierre V2 alignée avec la légende, tranche de dalle isométrique sur la carte réelle, puits de trou, curseur `crosshair` en mode peinture (`data-paint-mode`).
- **Plein écran** : bouton « Réduire » plus dupliqué dans la barre du plateau ; le rail latéral affiche un résumé du sort/plateau (AP/PO/zone/LdV) au lieu d'un grand vide quand la prévisu et la légende sont repliées.

## Retours bêta du 27/12/2026 — Lot D (livré)

- **Public regroupé** : `PublicBestiaryDirectory` (bloc unique Boss & Donjons / Bestiaire / Carte du monde, tokens sémantiques) monté sur `/boss` et `/bestiaire` ; filtres alignés sur l'interne (tranche de niveau ajoutée au bestiaire via `BOSS_LEVEL_BRACKETS`).
- **Perf publique** : `/boss` ne monte que 36 cartes à la fois (`VISIBLE_CARDS_BATCH`, bouton « Afficher plus ») ; `/bestiaire` charge les sprites à l'approche du viewport (`LazySprite` + `IntersectionObserver`, `fetchPriority="low"`) en gardant les liens SEO.
- **Overlay de raid** : la modale bestiaire utilise la même source et la même UI que le dashboard/public (`getMonsterFicheBySegment` → `MonsterFicheView`) ; l'ancienne vue compacte `getRaidBestiaryEntry` n'est plus branchée dans l'UI.

## Ops / restes

- Appliquer les migrations en bêta puis prod (`20270215000000_add_succes_seeks`, `20270216000000_add_encyclopedie_defis_modules`).
- Vérifier `challenges:manage` / `success:view` sur les rôles staff et membres ; activation des modules `encyclopedie` et `defis` (backfill auto).
- Contrôle visuel bêta 390/768/1024/1440 clair/sombre.
