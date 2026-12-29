# Active Context — SigilOS

> 📌 **Rotation (depuis le 20/09/2026)** : cette page ne garde que les **6 dernières sessions**.
> Les blocs plus anciens (26 au 20/09/2026) étaient archivés hors dépôt — ces archives ont été
> **supprimées le 20/09/2026** (`docs/arbo/ARCHIVES-TEMP-2026-09.md`) ; ils restent **intégralement**
> consultables via `git log -p -- docs/agents/activeContext.md` (l'historique git n'est pas concerné).
> En fin de session : ajouter le nouveau bloc EN HAUT, et **sortir le 7ᵉ** (récupérable via `git log`).

## Session 29/12/2026 — **Galerie : sprites de classe entiers animés (20 classes) + image OG épurée** — branche `feat/galerie-sprites-classes`

> **Demandes user** : « c'est quoi tous ces carrés vides et ce cercle sous l'image du personnage ? » sur l'image Discord ; « au niveau de Dofusbook/Duffus, plus épuré avec les vraies classes entières mouvantes ».
> **Mesures** : l'image OG dessinait les 16 cadres de slots même vides + un socle ellipse sous la tête ; la galerie n'affichait que la tête statique (`Head_*.png`). Pipeline POC 24/12 (client local `3.6/3.8`, UnityPy + rasterizer numpy) réutilisé : 20 classes extraites (bones `1-<breed>-static`, corps + tête homme par défaut), rendues en WebP animé idle transparent (~74–208 Ko) + statique (~5–9 Ko) dans `public/assets/dofus/classes/renders/`.
> **Fait** : carte galerie → sprite entier animé (`${cls.id}.webp`) sans socle ellipse, slots vides invisibles (seuls les objets équipés ont une tuile) ; image OG 1200×675 → sprite entier statique au centre, plus aucun cadre vide ni ellipse, emblème conservé en tête, cache invalidé (`?v=3`) ; garde `galerie-sprites` (4 tests) + `galerie-stuff-gouache`/`galerie-partage-discord` ajustés ; 40 WebP propres (0 métadonnée).
> **Preuves** : tests ciblés ~40 verts · `tsc` 0 · `lint` 0 · `check-media-metadata` 0 métadonnée.
> **Reste / ops** : PR → CI → merge `dev` → `deploy-beta <sha7>` ; contrôle bêta carte galerie + nouvel embed Discord (image v3) ; reste Services 5b/5c, Marché, preview build/sorts ; prod standby.

## Session 28/12/2026 — **Services (5a) : suppression complète du Coffre, configuration Discord corrigée par onglet** — branche `feat/services-sans-coffre`

> **Demandes user** : « le module service devient obsolète et pas fiable », « revoir tout le workflow », « on supprime toute la mécanique autour du coffre (uploads, stockage), on conserve les prêts et on fiabilise ».
> **Mesures** : `isCurrentDiscordConfigured` mappait services → salon des demandes et demandes/feedbacks → salon des prêts (bandeau « salon non configuré » à tort) ; le Coffre = 1 modèle + 1 enum + 3 colonnes `GuildConfig` + 2 modales/écrans + crons/recherche/activité.
> **Fait** : suppression complète du Coffre — `VaultEntry`/`VaultAction` retirés du schéma, migration destructive `20271228160000_remove_services_vault` (table + type + `vaultNotifyChannelId`/`serviceVaultEnabled`/`serviceVaultMessage`), suppression `vault-actions.ts`, `vault-form.tsx`, `vault-table.tsx`, onglet/props/CTA Coffre, admin (salon + maintenance), `cleanup-proofs`, `storage-actions`, `search-actions`, `command-menu`, activité/journal (`VAULT`), labels admin/tour/cron ; prêts (`GuildLoan`, `LoanForm`, `LoanCard`, rappels, `getLoansConfig`) conservés ; config Discord par onglet corrigée (annonces → forum `listingsDiscordConfigured`, demandes/avis → `servicesDiscordConfigured`, prêts → `loansDiscordConfigured`), bandeau réservé admin, membres plus bloqués ; admin `loans-settings-client` sans coffre ; garde `services-sans-coffre` (9 tests) + `services-da-gouache`/`dashboard-activity-feed` ajustés.
> **Preuves** : `npm run test:run` 1 068 fichiers / 10 522 tests verts · `tsc` 0 · `lint` 0 · migration jouée en local.
> **Reste / ops** : PR → CI → merge `dev` → **dump bêta obligatoire (`dump`) avant `deploy-beta`** (migration destructive) ; contrôle bêta onglets Services/Demandes/Avis/Prêts ; 5b/5c à suivre (taxonomie, contact, avis, embeds forum) ; prod standby.

## Session 28/12/2026 — **Galerie Stuff (6c) : worker `stuff-refresh` (budget, équité, jitter, disjoncteur, backoff)** — branche `feat/galerie-worker-refresh`

> **Demande** : rafraîchir les stuffs automatiquement, « avec rate limit etc tout prévu pour du long terme robuste et qui scale si bc de stuff sur le projet dans bc de guilde pour pas trigger dofusbook et notre worker ».
> **Mesures** : aucun rafraîchissement auto n'existait (bake manuel navigateur uniquement, 30/min/membre) ; la table `GalleryBuild` porte `nextRefreshAt`/`lastSyncedAt`/`syncAttempts` depuis 6b.
> **Fait** : politique pure `src/lib/stuff-refresh-policy.ts` (tour de rôle par guilde, plafonds, backoff 30 min→24 h borné, jitter, échéance) ; worker `src/workers/stuff-refresh-worker.ts` chargé par `metamob-worker.ts` (Job Scheduler `*/15 * * * *`) — budget `STUFF_REFRESH_MAX_PER_RUN` (20) / `STUFF_REFRESH_MAX_PER_GUILD` (5), séquentiel 2–4 s configurable, single-flight Redis (run + build), disjoncteur partagé `dofusbook-guard` (403/429/5xx), jamais de `force`, parse `processDofusbookRawData`, réécrit `GalleryBuild` + JSON du profil (uniquement si changé, sans redater `updatedAt`), `nextRefreshAt` TTL 7/14/30 j ; refresh manuel borné (cooldown 10 min/build Redis + quota 10/10 min/membre) ; route serveur du worker CF bornée 120/min/isolate ; garde `stuff-refresh-policy` (11 tests).
> **Preuves** : `npm run test:run` 1 068 fichiers / 10 523 tests verts · `tsc` 0 · `lint` 0.
> **Reste / ops** : PR → CI → merge `dev` → `deploy-beta <sha7>` (worker actif au redéploiement) ; variables `STUFF_REFRESH_*` optionnelles ; contrôle bêta (run auto loggué, refresh manuel) ; suite : Services (suppression Coffre + workflow/forum), Marché (FM/Dracorunes + assistant) ; prod standby.

## Session 28/12/2026 — **Galerie Stuff (6b) : table `GalleryBuild` indexée + double écriture et backfill idempotent** — branche `feat/galerie-table-builds`

> **Demande** : lot validé « migration additive + table dédiée indexée pour les builds » (réponse au cadrage) pour arrêter de charger tous les profils + JSON + votes en mémoire.
> **Mesures** : `getStuffGalleryPage` chargeait tous les profils actifs + tous les `dofusBookLinks` + tous les `BuildVote` puis filtrait/triait en Node ; aucune contrainte de volume.
> **Fait** : migration additive `20271228150000_add_gallery_build` (table `GalleryBuild`, unique `guildId+buildId`, index `guildId+updatedAt`, `guildId+classId`, `guildId+nextRefreshAt`, GIN tags, FK profil cascade) ; règles pures `src/lib/gallery-build-mappers.ts` (parsing Dofusbook, id externe aligné `BuildVote.buildId`, canonisation classe, tags, TTL 7/14/30 j) ; helper serveur `src/server/gallery-builds.ts` (upsert, sync profil, backfill marqueur Redis 1 h, `nextRefreshAt`/`lastSyncedAt`/`syncStatus`/`syncAttempts`) ; `getStuffGalleryPage` lit `db.galleryBuild` en SQL paginé/trié/filtré (recherche nom+auteur, tags multi, classe canonisée, tri votes/newest) + `attachItemSetsToBuilds` inchangé ; double écriture sur profil (`updateDofusBookLinks`), bake/refresh, variante, partage, suppression Discord, wipe RGPD ; `toggleBuildVote` transactionnel avec compteur dénormalisé ; garde `gallery-builds-mappers` (12 tests).
> **Preuves** : `npm run test:run` 1 067 fichiers / 10 513 tests verts · `tsc` 0 · `lint` 0 · migration jouée en local.
> **Reste / ops** : PR → CI → merge `dev` → `deploy-beta <sha7>` (migration additive à jouer sur bêta, puis prod standby) ; prochain lot Galerie : worker `stuff-refresh` (budget global, jitter, disjoncteur, `stale-while-revalidate`) ; contrôle bêta galerie.

## Session 28/12/2026 — **Galerie Stuff (vague 2) : partage Discord minimal + image OG 1200×675 façon Duffus** — branche `feat/galerie-partage-discord`

> **Demandes user** : « l'envoi sur Discord du stuff c'est juste pas possible, trop d'info, image laide ; sprites de classe et un truc stylé à la Duffus ».
> **Mesures** : l'embed listait 16 équipements + panoplies + tags + résistances + éléments + titre à emojis ; l'image OG faisait 584×490 (anneau d'icônes d'objets, sans tête ni texte).
> **Fait** : image OG 1200×675 (`src/app/api/og/build/[id]/route.ts`) — emblème + nom coloré par classe + classe/niveau/auteur, tête de classe sur socle au centre, 16 slots d'objets autour (4 gauche / 4 droite / arme-familier / 6 Dofus), stats clés en pied, tag `VARIANTE` seulement si calculée, textes échappés XML ; embed minimal (`gallery-actions.ts`) : titre sans emoji, description auteur, 2 champs max (Caractéristiques + Variante proposée), image versionnée `?v=2`, bouton lien « Voir sur Dofusbook » (« Voir la source » pour les skins), footer « Partagé depuis SigilOS », suppression équipements/panoplies/tags/résistances/éléments et emojis ; garde `galerie-partage-discord` (4 tests) + `dofus-variant-sharing` mis à jour.
> **Preuves** : tests ciblés 24 verts · `tsc` 0 · `lint` 0.
> **Reste / ops** : PR → CI → merge `dev` → `deploy-beta <sha7>` ; contrôle bêta partage Discord ; prochains lots Galerie : migration `GalleryBuild` + worker auto-refresh (§6b/6c) ; prod standby.

## Session 28/12/2026 — **Galerie Stuff (vague 1) : cartes légères, en-tête Gouache, pagination & modale à la demande** — branche `feat/galerie-stuff-gouache`

> **Demandes user** : « galerie à alléger, ça lag encore », « titre image gouache », responsive, zéro icône IA.
> **Mesures** : 24 cartes × `DofusbookPreview` complet (~1 100 lignes, ~20 tooltips Radix/carte), hero interne dupliquant l'en-tête + `gallery-hero-bg.png` 380 Ko, « Charger plus » qui empile les cartes, palettes en dur (`sky`, `emerald`, `#5865F2`) et emoji-icônes dans les toasts.
> **Fait** : `gallery-build-card.tsx` légère façon Duffus (tête de classe + emblème au centre sur socle, 16 slots d'objets autour en 6×5 sans tooltip, titre coloré par classe, stats clés icônes officielles, tags, auteur, actions) ; `gallery-skin-card.tsx` ; `DofusbookPreview` props `modalOnly`/`modalGouache` → preview complet monté uniquement à l'ouverture de la modale (portail DA) ; pagination serveur 24 (Précédent/Suivant, fin de l'empilement) ; barre de filtres sticky opaque conservée, toolbar Gouache ; page sous `DA_DASHBOARD_SCOPE`, en-tête Gouache + scène `entete-galerie.webp` (18 Ko) ; purge `gallery-hero-bg.png` ; variante toujours visible/bascullable (`applyVariantsToBuild`) ; garde `galerie-stuff-gouache` (7 tests).
> **Preuves** : tests ciblés 25 verts · `tsc` 0 · `lint` 0 · `check-media-metadata` 1 903 images / 0 métadonnée.
> **Reste / ops** : PR → CI → merge `dev` → `deploy-beta <sha7>` ; contrôle bêta 390/768/1024/1440 clair/sombre ; prochains lots Galerie : migration `GalleryBuild` + worker auto-refresh (§6b/6c) et partage Discord façon Duff (§6d) ; prod standby.
