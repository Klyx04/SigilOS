# Plan — Refonte Succès & Avis, Encyclopédie, Défis de Guilde (4 lots)

> Source unique du chantier. Statut et ordre : `docs/ROADMAP.md` (rang 20 + rang 76).
> Décisions actées le 27/12/2026. Dernière MàJ : 27/12/2026.

## Décisions

- **3 modules** : `succes` (existant, sidebar **Succès**, titre **Succès & Avis**), `encyclopedie` (nouveau, sidebar Outils), `defis` (nouveau, sidebar Progression).
- **Backfill** : les guildes avec `succes = true` reçoivent `encyclopedie = true` et `defis = true` (migration additive).
- **RBAC** : `success:view` pour Succès + voir/cocher Défis ; `challenges:manage` (ou admin) pour éditer les défis ; Encyclopédie ouverte aux membres connectés quand le module est actif (coches perso gardées par `success:view`).
- **Je cherche** : nouvelle feature, TTL **30 jours**, re-clic prolonge, validation du succès retire la recherche.
- **Défis** : palmarès simple sur `UserDefiProgress` + badges DEFI existants ; preuves / Hall of Fame complet renvoyés à `PLAN-DEFIS-PVM.md` lots 2-3.
- **Option posts DJ** : confirmation dashboard si le candidat a déjà validé un succès visé, pastilles sur les participants, champ Discord « Déjà validés ».

## Lot 1 — Fusion Succès & Avis (livré)

- Migration additive `20270215000000_add_succes_seeks` : `DungeonAchievementSeek`, `BountySeek` (unicité profil/cible, index TTL).
- Règles pures `src/lib/succes-social.ts` : TTL 30 j, `isSeekActive`, `computeCommonMissingAchievements`, filtre des membres.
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

## Ops / restes

- Appliquer les migrations en bêta puis prod (`20270215000000_add_succes_seeks`, `20270216000000_add_encyclopedie_defis_modules`).
- Vérifier `challenges:manage` / `success:view` sur les rôles staff et membres ; activation des modules `encyclopedie` et `defis` (backfill auto).
- Contrôle visuel bêta 390/768/1024/1440 clair/sombre.
