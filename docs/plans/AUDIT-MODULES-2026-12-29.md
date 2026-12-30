# Étude & audit exhaustif — Planning, Mini-jeux, Sondages, Carte du monde, Boutons/Notifications, Documentation

> **Date** : 29/12/2026 · **Branche** : `docs/audit-modules-29-12` (worktree séparé) · **Périmètre** : revue statique exhaustive du code, des données et des assets ; aucune modification de code produite par cette étude.
> **Méthode** : lectures ciblées, `git grep`, mesures de fichiers/données (`worldmap.json`, `harvest-resources.json`), comptages de motifs hors DA. Les chiffres cités sont reproductibles depuis ce worktree.
> **Statut** : document de décision. Aucun lot n'est ouvert tant que les arbitrages §7.2 ne sont pas tranchés.

---

## 0. Synthèse exécutive (à lire en 2 minutes)

| Module | Verdict global | Danger n°1 | Potentiel |
|---|---|---|---|
| **Planning** | Base utile mais **coquille lente et rigide** ; le besoin réel (planifier une soirée) n'est pas servi | Perf : 80–105 membres × 7 cellules non mémoïsées + payload complet de tous les profils + appel Discord live à chaque ouverture | **Fort** si recentré « trouver le meilleur créneau » (vue heatmap + événements) |
| **Mini-jeux** | Deux jeux existants mais **sécurité à refondre** (identité WS spoofable, scores client, `targetMapIds` exposé) ; UI hors DA ; bundle monolithique | P0 : usurpation d'identité WS + scores arbitraires + fuite de la map cible Guesser | **Très fort** : Sigil-Guesser public + 3e jeu « L'Atelier de Kerubim » (recette mystère) |
| **Sondages** | Module riche (4 familles) mais **faille d'usurpation de vote** + édition cassée + « micro » sur-ingénieré | `processPollVote` exporté accepte `verifiedUserId` ; `publishPollEmbed` sans whitelist | **Moyen** après durcissement ; DA Gouache à faire entièrement |
| **Carte du monde** | Cœur technique solide (tuiles HD, donjons, avis) mais **monolithe 3 758 lignes** + 713 motifs hors DA + 4,2 Mo JSON chargés à chaque visite | Poids réseau (4,2 Mo + 1,5 Mo) sur public comme interne ; quêtes absentes de la tuile | **Très fort** : refonte DA partagée, onglet Quêtes par tuile, interne/public unifiés |
| **Boutons & Notifications** | Fonctionnels mais **hétérogènes**, DA datée, 3 pollers 10 s en parallèle, boutons feedback/MAJ/soutien/créateurs redondants | `createNotification` server action publique + brouillons changelog exposés + tracker membre inter-guildes | **Fort** avec un langage unique « registre/planche/cloche » |
| **Documentation** | **Très laide et factuellement fausse** (32 fiches / 103 Ko de HTML en dur dans `src/`, 0 DA Gouache, recherche qui ne trouve qu'1 fiche PUBLIC sur 32, doc mini-jeux décrivant 3 jeux inexistants) | Contenu obsolète + RBAC trop large + règles de forme non appliquées | **Fort** : refonte DA + réécriture par module, `DocPage` seule source |

**Top 10 des actions à fort effet de levier (indépendamment des arbitrages)**
1. **Mini-jeux P0** : identité WS depuis `socket.data.userId` + vérification d'appartenance guilde ; supprimer les scores client-arbitraires ; retirer `targetMapIds`/`currentMapId` du flux en cours de partie (images via URI opaque) ; purger les actions legacy `geoguesser-multi-actions.ts`.
2. **Sondages P0** : retirer `verifiedUserId` de l'action exportée `processPollVote` (service interne uniquement).
3. **Notifications P0** : `createNotification` hors `"use server"` (ou protégée) + Zod ; `getChangelogEntries` ne doit plus exposer les brouillons internes.
4. **Sondages P1** : whitelist + salon imposé + rate limit sur `publishPollEmbed` ; corriger `updatePoll` (`.strict()` rejette les options).
5. **Carte du monde** : ne plus charger `harvest-resources.json` (4,18 Mo, 186 556 lignes) à l'ouverture de la carte ; le minifier (1,17 Mo) et le charger à la demande par métier ; sortir le mode `games` de `interactive-map-v2.tsx` (3 758 l.).
6. **Carte du monde** : créer un socle DA unique (`MapOverlayPanel`) et l'appliquer aux modales Avis / Archis / Récolte / Tuile / Donjon / Strat + unifier les landings interne/publique.
7. **Carte du monde** : ajouter l'onglet **Quêtes** de la tuile HD (données déjà en base : `DofusQuestEntry.mapId`, `objectives[].mapId`, `rush-quest-positions.json`) + onglets Récolte/Zaap.
8. **Planning** : geler le rendu (pré-index par membre + pagination/virtualisation + DTO allégé sans `legendaryCrafts` ni Discord `fresh: true` systématique) puis rendre les dates flexibles (créneaux horaires, absences multiples, overrides/reset, ISO week-year, Zod/RL).
9. **Docs** : supprimer le HTML en dur `OFFICIAL_DOCS` (32 fiches, 103 Ko, contenu faux) au profit des `DocPage` en base ; fermer `/docs/developer-guide` aux membres ; réparer la recherche (1 fiche PUBLIC sur 32) et le RBAC ; passe DA.
10. **Mini-jeux & DA** : ouvrir Sigil-Guesser en public (après P0) et cadrer le 3e jeu « L'Atelier de Kerubim » ; passation Gouache transversale (Mini-jeux, Sondages, Notifications, Carte du monde, Docs, Planning).

---

## 1. Module Planning de guilde

### 1.1 Ce que voit l'utilisateur (capture du 29/12/2026)

En-tête « Planning de Guilde » avec scène peinte générique (écran de téléphone/calendrier plat, 16 Ko, sans facture gouache), bouton « Documentation », bouton « Éditer mon planning » ; barre de recherche + navigation semaine + filtres « Tous 105 / Dispos cette semaine 1 / En congés 0 » ; grille membres × 7 jours. Sur la capture, **une seule personne est « dispo »** et **105 membres** sont chargés : le tableau est majoritairement vide (icône d'alerte grise dans chaque case), ce qui donne une impression de lourdeur sans valeur.

### 1.2 Constats mesurés

#### P0 — Performance (cause racine du lag)

- **Rendu non mémoïsé** : `guild-absence-calendar.tsx:113-155` (`SlotCell`) appelle pour **chaque cellule** `isOnVacation()` (3 allocations `Date`) puis `availabilityForDay()`. Or `availabilityForDay` (`:61-69`) fait `Object.keys(availability).some(...)` à **chaque** appel pour détecter l'ancien format. À 80 membres (taille de page par défaut, `PAGE_SIZE = 80`, `:55`) : **560 cellules** ; après « Afficher 25 membres de plus » (capture 105 membres) : **735 cellules** ; chaque frappe dans la recherche recalcule `rows` (`:186-220`) puis re-rend tout le tableau (`:461-481`). Aucune mémoïsation par membre, aucune virtualisation, aucune `content-visibility`.
- **`daySummary`** (`:225-233`) est appelé **deux fois par rendu** mobile (`:409`) et reparcourt tous les membres en refaisant les tests de congés/créneaux ; il n'existe **aucun récapitulatif par jour en desktop** (donc pas de « meilleur soir » lisible).
- **Payload serveur obèse** : la page `planning/page.tsx:33-50` exécute `getGuildMembers()` qui :
  - renvoie **tous les champs du profil** via `...p` (`profile-actions.ts:1870`) en plus de l'utilisateur et de `legendaryCrafts` inclus (`:1755-1760`) — alors que le planning n'utilise que `id, pseudoDofus, discordNickname, classe, roleName, user.image, availability, vacationStart/End/Reason, id` ;
  - appelle **Discord en direct** à chaque affichage (`listGuildMembers(guildId, 1000, { fresh: true })` + `fetchGuildRoles`, `:1775-1782`) en plus des requêtes Prisma, puis appelle encore la base pour les comptes Discord (`:1802-1805`) ;
  - est re-sérialisé une seconde fois par `JSON.parse(JSON.stringify(members))` (`planning/page.tsx:44`).
  - Sur une guilde de 100+ membres, cela cumule latence Discord + volume JSON + hydratation React de centaines de lignes.
- **Pas de cache** : `utils` de dates recalculés, `new Date()` dans `isToday` à chaque cellule/date, et `getISOWeek`/`getYear` recalculés. La navigation de semaine re-rend tout sans transition.

**Correctifs attendus** : DTO dédié `getPlanningMembers(guildId, week)` (select strict, pas de `legendaryCrafts`, pas de `...p`, Discord en cache ou sans `fresh` hors annuaire) ; pré-index `Map<profileId, {vacationRange, days}>` calculé **une fois** par semaine ; `memo` sur la ligne + `content-visibility: auto` ou virtualisation ; `PAGE_SIZE` 40 avec tri « meilleurs dispos d'abord » ; récap par colonne.

#### P1 — Rigidité des dates (demande explicite « dates assez fixées, pas très flexibles »)

- **Créneaux figés à 4 blocs de 6 h** : `matin 06-12`, `midi 12-18`, `soir 18-00`, `nuit 00-06` (`guild-absence-calendar.tsx:30-35`, `availability-heatmap.tsx:19-38`). Impossible de dire « samedi 14h-18h », « jeudi après 21h » ou « 30 min ce midi ». C'est un quart de journée, pas une plage horaire.
- **Semaine ISO comme seule granularité** : `availability-heatmap.tsx:120-125` et `guild-absence-calendar.tsx:169` écrivent une clé `YYYY-W#`. Deux bugs :
  1. `getYear()` au lieu de `getISOWeekYear()` : le lundi 29/12/2025 (semaine ISO 1 de 2026) est enregistré `2025-W1`, collision avec la semaine 1 de 2025 → décalage silencieux autour du Nouvel An. (Le popup de rappel et `dismissAvailabilityReminder` paddent `W01`, le planning non : `availability-reminder-popup.tsx:26-29`, `profile-actions.ts:1043`.)
  2. **Écrasement définitif du modèle** : `availabilityForDay` (`:61-69`) et `currentWeekData` (`availability-heatmap.tsx:144-146`) font `weekData || template` : dès qu'on touche un créneau d'une semaine, la semaine entière est copiée du modèle (`toggleSlot` `:175-194`), puis **ne suit plus jamais** les modifications du modèle. Aucun bouton « revenir au modèle / réinitialiser la semaine » ; les entrées `weeks[clé]` s'accumulent sans purge dans le JSON du profil.
- **Une seule période de congés** : `vacationStart`/`vacationEnd` sur le profil (`prisma/schema.prisma:782` + colonnes vacances). Impossible d'avoir deux absences (examens + vacances), une récurrence, ou un motif affiché autrement qu'en `title` au survol (`guild-absence-calendar.tsx:118`).
- **Bug congé sans date de fin** : `VacationMode` permet `noEndDate` et envoie `end: null` (`vacation-mode.tsx:47,53-60`), mais `isOnVacation()` exige `vacationStart && vacationEnd` (`guild-absence-calendar.tsx:72`) → un congé ouvert **n'apparaît jamais** dans le planning.
- **Édition coupée du planning** : `PlanningEditButton` (`planning-edit-button.tsx:62-84`) ouvre la heatmap des disponibilités **sans** le `VacationMode` : on ne peut pas déclarer un congé depuis `/planning`, seulement depuis l'onglet profil. De plus `updateVacationMode` ne revalide pas `/planning` (`profile-actions.ts:1101`) ni ne vérifie `end >= start`.
- **Navigation limitée** : le sélecteur de mois ne propose que **6 mois à partir d'aujourd'hui** (`guild-absence-calendar.tsx:292-318`) ; impossible de sauter à un mois passé ou au-delà de 6 mois, hors flèches ±4 semaines. Pas de date picker, pas d'export ICS, pas de lien profond `?week=2027-W05`.
- **Saisie par debounce sans confirmation** : `AvailabilityHeatmap` sauvegarde via `useDebouncedCallback(..., 1000)` (`availability-heatmap.tsx:162-164`) sans bouton Enregistrer ni annulation. Fermer la modale dans la seconde qui suit un clic perd silencieusement la modification ; il n'y a aucun état « enregistré » ni rollback en cas d'erreur serveur.
- **Validation serveur absente** : `UpdateAvailabilitySchema` déclare `availability: z.any()` (`profile-actions.ts:95-100`) — aucune borne de taille, de forme, de nombre de semaines ; `updateAvailability` (`:969-1011`) n'a **ni rate limit ni vérification `isMember`** (seulement authentifié), et accepte `targetUserId` uniquement pour les super-admins. Un client peut envoyer un JSON arbitrairement gros dans la colonne `Json` du profil. `updateVacationMode` n'a pas de rate limit non plus et ne borne pas la cohérence des dates.
- **Sémantique du filtre « Dispos cette semaine »** : `hasSlots` = au moins un créneau dans la semaine (`:196-199`), pas « disponible aujourd'hui » ou « ce soir ». L'utilisateur qui cherche qui joue ce soir ne l'obtient jamais.

#### P1 — UX / DA

- **Codes couleur incohérents entre les deux composants** : le calendrier utilise `warning` pour matin et après-midi, `info` pour soir et nuit (`guild-absence-calendar.tsx:31-34`) ; la heatmap utilise `accent` pour matin, `warning` pour midi, `info` pour soir **et** nuit (`availability-heatmap.tsx:40-64`) — deux créneaux partagent exactement la même couleur (soir/nuit) et la légende annonce des couleurs différentes du calendrier.
- **Icône « non défini » = `AlertCircle`** (cercle d'alerte) dans chaque case vide (`:129-133`) : sur la capture, chaque case affiche une icône d'alerte/erreur grise, ce qui donne un écran « en erreur » permanent et participe à l'effet « lag/IA ». Un tiret neutre ou un vide assumé serait plus lisible.
- **En-tête & icône génériques** : `entete-planning.webp` (16 Ko, 1280×720) est une illustration **plate façon UI/IA** (un écran de téléphone avec une grille de calendrier) et non une peinture Gouache ; elle est posée comme `sceneSrc` mais le rendu ne raconte rien de la guilde (pas d'agenda, pas de personnages, pas de matière). Le pictogramme du module est le Lucide `CalendarClock` générique. À remplacer par une scène Gouache dédiée (agenda/parchemin de guilde épinglé sur planche, ou table de préparation de raid) + icône officielle Dofun ou Lucide cohérente — jamais une illustration fonctionnelle générée.
- **Surcharge de bordures** : chaque cellule, chaque badge de créneau, chaque bouton de filtre, chaque barre d'outils a son `border border-border bg-surface rounded-lg` : effet « boîtes dans des boîtes » typique du slop. Le test `planning-gouache.test.ts` vérifie l'absence de `rounded-2xl`, d'ombres et de couleurs interdites, mais laisse passer cette sur-structuration et ne vérifie ni la lisibilité réelle ni la performance.
- **Densité desktop** : 8 colonnes × 100 lignes, chaque case jusqu'à 4 mini-badges (`:137-152`) ; sur grand écran 1 440 px, la lisibilité est faible (10-11 px) et le survol n'aide que par `title` natif (pas de tooltip stylé, pas de détail au clic).
- **Accessibilité** : la grille desktop est une succession de `div` ; les cellules ne sont pas focusables ni étiquetées (`title` seul) ; la heatmap a des `<button>` mais sans `aria-pressed` ni libellé accessible (seulement des `<div>` de points colorés, `availability-heatmap.tsx:329-373`). Le contraste des `text-[10px]`/`text-[11px]` sur `surface` est limite.
- **Commentaire IA résiduel dans le code** : `availability-heatmap.tsx:171-174` contient un bloc de commentaire de génération (« Wait, I can't replace `toggleSlot` AND the render loop... ») laissé dans le `setGlobalData`. Défaut d'hygiène à supprimer et signal de dette.

### 1.3 Refonte proposée

**Cap produit** : passer de « tableau de présence passif » à **« trouver quand jouer »**.

1. **Vue Semaine (défaut)** : en-tête compact avec sélecteur de date (date picker natif + boutons Aujourd'hui / ‹ / ›), filtres par classe/rôle/créneau/jour, et **bandeau « Meilleurs créneaux »** (ex. `Jeu 18-00 · 14 dispo`, `Sam 12-18 · 9 dispo`) calculé côté client en O(n). Tableau virtualisé (react-window ou CSS `content-visibility: auto`) paginé par 50, tri par disponibilité du jour puis nom. Cellule = 4 pastilles compactes avec `aria-label` + tooltip au survol/clic (panneau latéral membre avec ses dispos de la semaine).
2. **Vue Mon planning** : grille 7 jours × créneaux **horaires** (défaut 2 h ou curseur début/fin, modèle hebdo) + **exceptions par date** (« mardi 6 janvier 20h-23h »), regroupées et supprimables (« Reprendre le modèle »). Absences multiples : liste de périodes (`start/end/reason`, date de fin optionnelle) au lieu d'un couple unique. La modale d'édition depuis `/planning` inclut les deux onglets (Dispos / Absences). Enregistrement optimiste avec bouton « Enregistrer » (ou autosave annulable de 2 s avec toast), validation Zod stricte (bornes de taille, 52 semaines max, purge > 12 semaines).
3. **Modèle de données** (additif, à valider selon skill `prisma-change`) : soit conserver le JSON avec schéma Zod strict et purge, soit normaliser en `AvailabilitySlot(profileId, date|null, weekday, startMinute, endMinute)` + `ProfileAbsence(profileId, startDate, endDate?, reason, visibility)`. Recommandation : normaliser `ProfileAbsence` (requêtes par plage, multi-absences) et garder `availability` en JSON borné v2 (template + overrides datés, migration douce de l'existant).
4. **Lien avec les sondages de dates & le calendrier** : bouton « Proposer un créneau » qui pré-remplit un sondage de dates avec les 3 meilleurs créneaux de la guilde ; rappels Discord (absence) et ICS.
5. **DA** : page sous `[data-da="wakfu"]` (déjà le cas), nouvelle scène peinte dédiée (agenda/planche de guilde), palette unique des créneaux (4 teintes sémantiques `--da-*`), suppression des bordures redondantes, cartes en planche/parchemin, `--da-rough` sur la grille, vérification capture 390/768/1024/1440 clair/sombre. Le verrou `planning-gouache.test.ts` à étendre (interdiction `AlertCircle` pour « non défini », harmonisation des couleurs, scène peinte non-plate ? — au moins une scène validée visuellement).
6. **Perf cible** : première peinture < 150 ms sur 100 membres (mesure Lighthouse locale), payload serveur < 60 Ko pour 100 membres (vs plusieurs centaines de Ko aujourd'hui), zéro appel Discord au rendu du planning (cache 10 min ou pré-synchro).

**Lots indicatifs** : P-1 DTO + pré-index + pagination (perf immédiate) · P-2 flexibilité dates/absences + Zod/RL + corrections bugs clés (ISO week-year, noEndDate, revalidation) · P-3 refonte visuelle + scène + accessibilité · P-4 lien sondages/ICS.

---

## 2. Module Carte du monde

### 2.1 Performance mesurée

- **`harvest-resources.json` : 4 181 Ko (4,18 Mo), 186 556 lignes, chargé systématiquement** par `interactive-map-v2.tsx:248-271` au montage de **toute** carte (interne, publique, overlay), même si le panneau Récolte n'est jamais ouvert. Le fichier est **pretty-printé** : minifié il tombe à **1 170 Ko** (−72 %) pour seulement **5 métiers, 85 ressources, 7 335 spots** (Bûcheron 2 462, Alchimiste 2 120, Pêcheur 1 905, Paysan 451, Mineur 397). Correctif : minifier + spliter par métier (chargement à l'ouverture du panneau) + compression Brotli/Caddy ; gain immédiat ~3 Mo par visite.
- **`worldmap.json` : 1 523 Ko**, 1 ligne, `maps` **15 002**, `subareas` 591, `dungeons` 211, `worlds` 3 (le champ `worlds` interne au JSON est redondant avec `worlds.json` 54 Ko). Chargé et parsé côté client à chaque montage par `map-viewer.tsx:60-95` (avec `worlds.json` et `hidden-map-zones.json`). Piste : servir un index par monde ou un binaire compact ; au minimum garder `cache: no-cache` (ETag) et ne pas re-parser 15 000 maps pour n'afficher qu'un monde.
- **Monolithe client** : `interactive-map-v2.tsx` = **3 758 lignes** et embarque dans le même composant la carte, la récolte, les superpositions (zaaps, passages, donjons, ocre), le **mode mini-jeux complet (Sigil-Guesser + salons + sockets)** et l'UI de classement. Il importe statiquement `socket.io-client`, `framer-motion`, 15 actions serveur (`submitGeoguesserScore`, `createGeoguesserSession`, `getBombLadder`, …) et `playSoundEffect`. `leaflet-map-core.tsx` = **1 744 lignes**. Conséquence : la carte **publique** (`/carte-du-monde`) télécharge le code des mini-jeux et de la récolte. Correctif : extraire `MapGamesPanel` + `useGeoguesserSocket` dans des chunks dédiés importés uniquement quand `activeTab === 'games'` / `/mini-jeux`.
- **Actions appelées à chaque montage** : `getOcreDungeonMapIds()` (`:231-238`, requête DB sans cache) et `getBountiesForMap` à l'ouverture du panneau Avis (jusqu'à **200 lignes** non paginées, sans cache serveur, `game-data-actions.ts:2716-2779`). Ajouter cache mémoire/TTL, et charger l'ocre à la demande (toggle du calque).
- **Autres points** : `console.error` dans le client (`:266`, règle zéro `console.*`) ; le filtre `activeMaps` parcourt 15 002 maps à chaque changement de monde (vérifier mémoïsation, `:418+`) ; `geoguesser-multi-actions.ts` / `game-data-actions.ts` sont d'énormes fichiers (le dernier dépasse 4 000 lignes) ; l'overlay public a son propre fetch complet.

### 2.2 DA et harmonisation des surfaces

- **Aucune DA Gouache sur la carte** : le module est explicitement « dark-locked » (`interactive-map-v2.tsx:2`, `MapDetailsPanel.tsx:2`, `bounty-map-panel.tsx:2`, etc.). Comptage automatisé des motifs interdits (palette en dur, hex, `rounded-2xl/3xl`, `backdrop-blur`, `shadow-sm…2xl`, `font-black`, `tracking-widest`) : **713 occurrences sur 19 fichiers**, dont **360 dans `interactive-map-v2.tsx`**, 48 `ZoneDetailModal`, 43 `RaidStratDrawer`, 39 `MapDetailsPanel`, 33 `leaflet-map-core`, 33 `secret-passages-overlay`, 25 `GeoguesserHUD`, 25 `harvest-opti-farm-panel`, 16 `DungeonDetailModal`.
- **Cinq langages visuels cohabitent** pour des surfaces équivalentes :
  | Surface | Composant | Style actuel | Problèmes |
  |---|---|---|---|
  | Avis de recherche | `bounty-map-panel.tsx` (panneau latéral 310 px) | `rounded-2xl bg-card/95 backdrop-blur-xl shadow-2xl`, titre `font-black uppercase italic tracking-widest`, `text-[10px]` | Glassmorphism interdit, typo « IA », pas de mobile bottom-sheet, score/tri absent |
  | Archimonstres / Boss / Monstres / Ocre | `archimonster-map-modal.tsx` (modale centrée) | fond `#080a10`, bord `white/10`, `rounded-3xl`, `shadow-[0_40px_80px…]`, `✕` texte, `text-amber-400` | Autre fond/rayon que la modale voisine, champ unique très serré, `font-black` partout |
  | Récolte Opti-Farm | `harvest-opti-farm-panel.tsx` (panneau latéral) | `bg-card/95 backdrop-blur-xl`, `bg-sky-500/15`, `text-sky-300`, `bg-emerald-500/20`, emoji `⛏️` de repli (`:294`), `rounded-2xl` | Couleurs hors palette, emoji-icône, `animate-spin-slow`, emoji de métier |
  | Tuile HD / zone | `ZoneDetailModal.tsx` + `MapDetailsPanel.tsx` | mélange `bg-[#080a10]`, `border-emerald-500/20`, `rounded-[2rem]`, `text-sky-400`, `bg-amber-500 text-black`, cartes `rounded-2xl`, fallback tuile `tiles/w1/1/1.webp` codé en dur | Aucune hiérarchie commune avec les panneaux précédents ; fallback faux pour les autres mondes ; infos en double entre `MapDetailsPanel` et `ZoneDetailModal` |
  | Donjon | `DungeonDetailModal.tsx` | plus sobre (tokens, `rounded-xl`, `bg-surface/60`) mais reste `amber/sky/emerald` et `font-bold uppercase` | Bonne base à généraliser, mais ne partage aucun composant avec les autres |
  | Landings | `worldmap-landing.tsx` (interne) vs `WorldmapLandingPublicClient.tsx` (public) | interne : `bg-sky-500/15`, `rounded-2xl`, `backdrop-blur-md`, `shadow-sm`, `text-zinc-100` ; public : système `reg-*` | Deux landings dupliquées, aucune en Gouache ; interne hors DA, public hors Gouache |
  | Overlays | `WorldmapPublicOverlayClient.tsx`, `WorldmapStandaloneOverlayClient.tsx` | header `#0d111c`, `bg-emerald-500/20`, `rounded-md`, `font-black uppercase`, compteur `text-amber-300` | Copier-coller entre les deux overlays (69 lignes identiques), DA « dashboard », pas de mode clair |
  | Stratégie Raid / Passages secrets / Aide / Minimap | `RaidStratDrawer.tsx`, `secret-passages-overlay.tsx`, `MapHelpCard.tsx`, `MinimapWrapper.tsx` | 43 + 33 + 13 + 12 motifs hors DA | Hétérogène |

- **Proposition DA « Carte du monde Gouache »** : conserver la carte elle-même (tuiles, rendu Leaflet) et l'overlay HD comme surface sombre fonctionnelle, mais **habiller tous les panneaux et modales** avec un socle unique `MapOverlayPanel` sous `[data-da="wakfu"]` :
  - Panneau parchemin/planche sombre (encre `--da-ink`, papier `--da-paper`, bord 1,5–1,8 px irrégulier `#da-rough`), en-tête : icône officielle de la couche (zaap, donjon, avis, récolte, quête) + titre lisible (pas de `font-black italic uppercase tracking-widest`) + compteur en pastille + fermeture `X` Lucide ; une seule famille de rayons courts.
  - Interchangeabilité **panneau latéral ↔ bottom sheet mobile** (le panneau Avis/Récolte devient un tiroir à 390 px), modales centrées pour les fiches (Donjon, Zone, Archi).
  - Recherche unique, filtres en chips sobres, lignes de liste `min-h-11`, images officielles du jeu, jamais d'emoji como icône.
  - Les **illustrations d'ambiance** (en-tête de landing, bandeau Avis) doivent être des scènes gouache originales (skill `illustrations-gouache`) ; l'icône de couche reste un asset officiel Dofus ou Lucide.
  - Verrou de test : étendre `da-wakfu.test.ts` ou créer `worldmap-da.test.ts` (interdiction palette en dur/hex/backdrop-blur/font-black/rounded-2xl dans `src/components/worldmap/**` et `src/app/carte-du-monde/**`).

### 2.3 Onglet « Quêtes » par tuile HD

- **État actuel** : l'onglet « Tuile HD » de `ZoneDetailModal.tsx:225-250` propose 4 onglets : **Tuile HD**, **Archimonstres**, **Avis de recherche**, **Familles**. Les donjons sont listés dans la colonne droite de l'onglet Tuile. **Aucun onglet Quêtes, aucune section Récolte, aucun Zaap, aucun Succès.** L'utilisateur qui clique une tuile pour « savoir ce qu'il y a à faire ici » n'obtient ni quêtes, ni ressources, ni zaap le plus proche (sauf dans `MapDetailsPanel`, panneau distinct, qui affiche le zaap mais reste un autre parcours).
- **Les données existent déjà** :
  - `DofusQuestEntry` (`prisma/schema.prisma:3564+`) porte `mapId Int?`, `posX/posY`, `positions Json`, `coords Json`, `objectives Json`, `npcSubArea`, `questType`, `isDungeon`, `isOptional`, lien `chain` → Dofus.
  - `quest-content.ts:21-27` : le résumé canonique d'objectif porte `mapId: number` — donc une clé **mapId exacte** pour rattacher les objectifs de quête à la tuile HD (`/game-data/hd_maps/{mapId}.webp`).
  - `public/game-data/quest-names.json` (60 Ko), `quest-prerequisites.json` (133 Ko), `src/data/rush-quest-positions.json` (90 Ko) et `src/lib/rush-success-quests.ts` fournissent les libellés/positions.
  - Deux actions existent déjà : `getQuestsByZone` (`game-data-actions.ts:1952-2001`) et `getQuestsAndGuidesByPosition` (`:2004-2099`) — **aucun appelant dans `src/` ou `tests/`** (code mort). Elles sont en plus dangereuses/perf : aucune auth, aucun Zod, et `getQuestsAndGuidesByPosition` charge **toutes** les `guideSequence` + parse tous les `mapPositions` en mémoire à chaque appel, par comparaison O(n).
- **Implémentation recommandée** :
  1. Remplacer ces deux actions par **une action unique bornée** `getMapTileDetails({ mapId, guildId?, isPublic })` : Zod (`mapId` entier positif borné), auth/RBAC si `guildId` fourni, sinon lecture publique sans écriture ; renvoie en un payload : zone/sous-zone, coordonnées, `hdMapAvailable` (manifeste), familles/monstres, archimonstres (+ état Ocre de la guilde si interne), avis, donjons, **quêtes/objectifs liés par `mapId` (fallback `posX/posY`) avec lien guide**, **récolte par métier/niveau** (depuis l'index minifié), zaap le plus proche, succès éventuels.
  2. **Onglet Quêtes** : liste groupée « Quêtes en cours/à faire ici » (interne : progression éventuelle de la guilde ; public : liste neutre) avec nom, type, étape, objectif local, Dofus lié, clic → fiche/guide. Les objectifs « sur cette map » viennent de `objectives[].mapId` quand disponible, sinon de `DofusQuestEntry.mapId/posX/posY`.
  3. **Onglet Récolte** : ressources présentes sur la tuile (métier, niveau, icône locale) + bouton « Voir sur la carte » (active le calque Récolte centré sur la tuile).
  4. **Onglet Zaap / Transports** : zaap le plus proche avec commande `/travel` copiable et distance (aujourd'hui dans `MapDetailsPanel`, à rapatrier dans l'onglet Tuile HD pour supprimer le doublon de parcours).
  5. **Perf** : charger ces onglets à la demande (un appel par onglet, `loading.tsx` local), mémoïser par `mapId`, jamais de balayage de toutes les `guideSequence`.
  6. **Vérifier la couverture des données** avant promesse produit : compter en base les `DofusQuestEntry` avec `mapId IS NOT NULL` et les objectifs de `contentJson` portant un `mapId` (requête SQL en lecture seule sur la bêta, hors de ce worktree). Si la couverture est faible, l'onglet affiche un état vide honnête et le remplissage devient un lot data dédié (siphon quêtes/DofusDB).

### 2.4 Différences interne / public

- **Ce qui est déjà prévu** : `MapViewer` → `InteractiveMapV2` reçoit `isPublic` ; `ZoneDetailModal` en mode public masque les statuts Ocre de guilde, les échanges Ocre et le statut de possession (`isGuildMode = !isPublic && !!guildId`, `:44`) ; `DungeonDetailModal` masque les membres de guilde, le bouton « créer un groupe » et les liens internes (`canShowGuildMembers`, `:118-119`) et expose `publicHref` ; la page publique `/carte-du-monde` a son JSON-LD, ses métadonnées et son overlay `/overlay/worldmap`.
- **Failles / incohérences mesurées** :
  - `guildId` est déduit **du pathname côté client** : `window.location.pathname.split('/')[2]` (`interactive-map-v2.tsx:351`). Sur `/carte-du-monde`, cela vaut `"carte-du-monde"` ; sur `/overlay/worldmap`, `"worldmap"` — une valeur truthy qui circule dans les composants. À remplacer par une prop explicite (`guildId?: string | null`) et un mode `public` dérivé côté serveur.
  - **Surface publique non durcie** : `searchArchimonstresForMap` est appelable sans session ; son rate-limit est clé `map:search:${userId}:${filter}` avec `userId = 'anonymous'` → **tous les visiteurs publics partagent le même quota** (30/10 s) et peuvent se bloquer mutuellement ; le fallback DofusDB non authentifié peut déclencher un **`db.archimonstre.upsert`** (`game-data-actions.ts:2583-2616`) = écriture DB depuis une recherche publique (pollution/abus). `getArchimonstresByFilter` et `getBountiesForMap` n'ont ni auth ni rate limit ; `getBountiesForMap` renvoie jusqu'à 200 lignes à chaque requête.
  - `getZoneArchmonsters`, `getZoneMonsters`, `getBountiesForZone`, `getDungeonsForSubArea` sont appelés **en parallèle à chaque ouverture de zone** (`ZoneDetailModal.tsx:98-152`), même en public ; l'effet ne dépend ni de `position` ni de `mapId` (`:152`) → cliquer une autre tuile de la même sous-zone (même `zoneName`) ne recharge pas les données, et l'onglet revient à « tuile » à chaque ouverture (`:100`).
  - `/api/worldmap/location` n'a pas de borne sur le nombre d'ids `zone`/`map` demandés (payload potentiellement gros, bien que limité par la longueur d'URL) et son cache process n'est pas invalidé par mtime (contrairement à `worldmap-data.ts`).
  - **Duplication des landings** : `worldmap-landing.tsx` (interne) et `WorldmapLandingPublicClient.tsx` (public) racontent la même chose avec deux designs et deux jeux de textes ; la landing interne est un copier-coller hors DA (`bg-sky-500/15`, `text-zinc-100`, `rounded-2xl`, `backdrop-blur-md`) et la publique utilise `reg-*` (Registre) alors que la DA cible est Gouache.
  - **SEO / partage** : la carte ne synchronise pas son état dans l'URL (monde, x, y, zoom, onglet) ; pas de bouton « partager ce lien » ; le mode public plein écran masque le header et le footer ; `/carte-du-monde` a `revalidate = 86400` mais le contenu principal (carte) est client. À prévoir : deep links (déjà supportés au montage `?x=&y=&zoom=&world=&zone=` mais jamais mis à jour), partage, sitemap/canonical déjà là.
  - **Contenu interne vs public** : les conseils de `MapHelpCard`, la récolte « Opti-Farm » (circuits optimisés), les marqueurs Ocre de guilde et le lancer de donjon/groupe sont des fonctions de guilde ; en public, garder la consultation (zaaps, donjons, quêtes, récolte brute, avis, archis) et masquer clairement tout ce qui dépend d'un profil ou d'une guilde. Un même composant avec `mode: 'public' | 'guild'` et un test de non-fuite (aucun `guildId` ni action de guilde rendue en public) verrouillera cela.

### 2.5 Modales Avis / Archi / Récolte — cible harmonisée

| Besoin | Aujourd'hui | Cible |
|---|---|---|
| **Avis de recherche** | Panneau latéral glass, liste + recherche, clic recentre la zone | **Même panneau** mais DA parchemin, filtres niveau/zone, carte de fiche latérale (BountyFiche déjà existante) sans dupliquer la modale ; mobile = bottom sheet |
| **Archimonstres** | Modale centrée séparée, filtres archis/boss/mobs/ocre, dropdown multi-zones | **Même panneau/modal** que Avis (onglets Archis / Boss / Monstres / Ocre dans une seule surface de recherche) ou fiche « Tuile » onglet Archis réutilisée ; un clic = même comportement (recentrage + encadré + icône clignotante) |
| **Récolte** | Panneau latéral glass distinct, filtres métier/niveau, calculs de circuits | Panneau DA commun, métier = icônes officielles (pas d'emoji), chargement du JSON par métier à l'ouverture ; « Opti-Farm » = onglet ou action secondaire, pas un autre univers visuel |
| **Tuile HD / Zone** | `ZoneDetailModal` (onglets) + `MapDetailsPanel` (panneau flottant) = deux UI pour la même tuile | **Une seule** surface « Tuile » : grande tuile HD + onglets (Quêtes, Monstres/Familles, Archis, Avis, Donjons, Récolte, Zaap) + coordonnées copiables ; `MapDetailsPanel` devient la version compacte du même composant (overlay/minimap) |
| **Donjon** | Modale sobre mais isolée | Reprendre `DungeonDetailModal` comme base et appliquer le socle commun |
| **Overlay PiP** | Header copié-collé, DA dashboard | Header Gouache compact unique partagé entre `/overlay/worldmap` et `/overlay/worldmap/[guildId]` (un composant, un test) |

---

## 3. Module Sondages

### 3.1 Cartographie fonctionnelle

Quatre familles coexistent, avec des modèles et des cycles de vie distincts :

1. **Sondage classique** (`Poll`/`PollOption`/`PollVote`, `/sondages`) : création en 2 étapes (`poll-creator.tsx`), vote web ou bouton Discord `poll:vote:<optionId>` (`publish.ts`), clôture manuelle / paresseuse (`lazyClosePollsForGuild`) / cron 30 j (`autoCloseExpiredPolls`), archives (`/sondages/archives` réutilise `PollList`).
2. **Sondage de dates sur un post** (`PostDatePoll*`) : rattaché à un événement calendrier, un post DJ ou une run Songes ; vote réservé aux inscrits ; application de la date gagnante ; publication dans un fil Discord.
3. **Sondages programmés / récurrents** (`ScheduledPoll*`, staff) : publication par cron chaque minute avec revendication atomique, série `seriesId`.
4. **Sondage libre Discord `/poll`** (`DiscordPoll*`) : jamais listé sur le dashboard.

Permissions : consultation = module `polls` + `community:access` ; création classique = admin ou grant SigilOS `poll-creator` actif (le « **micro** ») ; modification = admin ou créateur **avec micro** ; clôture = admin ou créateur sans micro ; suppression = `SYSTEM_CONFIG` ; programmes = `staff:scheduled_polls`.

### 3.2 Sécurité — constats

#### P0 — Usurpation de vote via `processPollVote` (vérifié)

`processPollVote(discordGuildId, profileId, optionId, verifiedUserId?)` est exportée d'un fichier `"use server"` (`poll-actions.ts:810-835`) : c'est donc une **server action appelable par HTTP**. Le 4ᵉ paramètre `verifiedUserId` court-circuite `auth()` (`:829-834`) ; le commentaire promet qu'il vient « UNIQUEMENT de `/api/discord/interactions` », mais **rien ne le prouve côté serveur**. N'importe quel client peut appeler l'action avec l'identifiant interne d'une victime et voter à sa place (ou consommer son quota). Correctif : extraire le cœur dans `src/server/polls/*` (sans `"use server"`), n'exposer qu'un wrapper `castVote` sans `verifiedUserId`, et appeler le service interne depuis la route interactions. Test de non-régression obligatoire.

#### P1

- **Édition de sondage cassée** : `UpdatePollSchema` est `.strict()` et n'accepte ni `options` ni les champs Discord (`poll-actions.ts:177-187`), or le client envoie `updatePoll({ ...pollData, pollId })` avec tous les champs (`poll-creator.tsx:291-311`) → rejet Zod « Données invalides » systématique. Aucun test d'action.
- **`publishPollEmbed` contourne la whitelist** (`poll-actions.ts:1188-1212`) : accepte `mentionEveryone` et `mentionRoleId` sans filtrage, aucun rate limit ; `publishPollToDiscord` vérifie seulement que le salon appartient à la guilde → un créateur peut publier dans n'importe quel salon avec `@everyone` ou un rôle arbitraire.
- **Module `polls` non appliqué** sur `getPolls` (`:326-333`), `getPoll` (`:395-400`), `castVote` (`:777-791`) : seule `COMMUNITY_ACCESS` est vérifiée, la lecture/vote direct par action reste possible module désactivé. `autoCloseExpiredPolls` est exportée sans auth (`:292`).
- **`closePoll` sans garde d'état ni rate limit** (`:1032-1096`) : `update` inconditionnel, double clic → décision réécrite, message résultat renvoyé, re-notification de tous les votants. Incohérence : le créateur peut clore sans micro mais doit avoir le micro pour modifier.
- **Course sur le micro** (`:1301-1380`) : `findFirst` → `updateMany` → `upsert` hors transaction ; deux appels simultanés peuvent laisser deux grants actifs ; `getMicroStatus` prend un `findFirst` sans `orderBy`. Aucun rate limit sur `acquire`/`release`. Un super-admin révoque le micro d'autrui sans notification.
- **Fail-closed Discord incomplet** : `datepoll:vote` et `poll:vote` (`interactions/route.ts:987-1003, 1039-1068`) n'utilisent que `resolveActiveGuildProfile` (profil ACTIVE) ou un lookup direct : vote possible module désactivé / sans permission.

#### P2

- `updatePollSettings` sans Zod runtime ni rate limit (`poll-actions.ts:118-146`) ; `CreatePollSchema` ne borne pas le format snowflake des rôles (filtré whitelist ensuite) ; `checkPollCooldown` requête `db.poll` sans filtre `guildId` (`:228-241`) ; doublons `ctx.isAdmin || ctx.isAdmin` (`:198,230`) ; `checkUserHasPollRole(guildId, userId)` ignore `userId` (`:220`).
- Double rate-limit vote web : `castVote` limite 30/min (`:788`) puis `processPollVote` re-limite avec la même clé (`:851`) → 15 votes effectifs/min.
- Votes non transactionnels : lecture → `deleteMany` → `create` hors transaction (`:880-905`, etc.), pas de contrainte d'unicité par votant/sondage.
- `createPoll` : échec Discord ignoré (`:653-660`) ; renvoie `success:true` avec `error` si salon absent (`:645-651`).
- UI/action divergentes : bouton Supprimer visible pour le créateur alors que `deletePoll` exige `SYSTEM_CONFIG` ; `poll-creator.tsx:157` appelle `getPollSettings` (admin) pour tous les membres alors que `getPollPublicConfig` est chargé par la page puis jamais transmis.
- Dates de post : `voteOnPostDatePollAction` ne vérifie pas les permissions du module source (`post-date-poll-actions.ts:277-313`) ; `dreamRun.count` compare encore `[internalGuildId, discordGuildId]` (`:161-163`). Le reste du service dates est solide (isolation, gardes d'état, Zod, rate limits).
- Crons : `verifyCronSecret` présent sur les deux routes ; `autoCloseExpiredPolls` sans `take(200)` et suppressions Discord séquentielles.

### 3.3 Performance & qualité

- **Fichiers monolithiques** : `poll-actions.ts` ~1 450 l., `post-date-poll-service.ts` ~1 270 l., `poll-detail.tsx` ~970 l., `poll-creator.tsx` ~785 l., `post-date-poll-section.tsx` ~766 l., `scheduled-poll-actions.ts` ~578 l., `post-date-poll-actions.ts` ~566 l., `poll-list.tsx` ~493 l., `scheduled-poll-form.tsx` ~457 l.
- **N+1 dates** : `getPostDatePollsForSource` boucle sur chaque sondage et appelle `getPostDatePollViewerEligibility`, qui recharge le sondage complet alors que `rows` est déjà chargé.
- **O(N²) filtre participation** : `getPollParticipationFilters` fait `discordMembers.find(...)` pour chaque profil (`poll-actions.ts:997-1006`) → Map par discordId.
- **Polling 10 s** : `PollList` et `PollCreator` appellent `getMicroStatus` (3 requêtes) toutes les 10 s par onglet ouvert ; `PollDetail` re-fetch tout après chaque vote (`router.refresh()`).
- **`getPoll`** charge tous les votants nommés + tous les membres actifs + votes distincts sans pagination ; **`getPolls`** renvoie tous les sondages/options sans pagination et **ne calcule jamais `totalVotes`** alors que `PollList` s'en sert pour le compteur global et le tri « Plus votés » → toujours 0. Archives : tout chargé puis filtré côté client.
- `src/app/dashboard/[guildId]/sondages/sondages-wip-state.tsx` est **mort** (aucune référence) à supprimer.
- Tests : 10 fichiers / ~173 cas, mais aucun test d'action (auth, IDOR, rate limit, `processPollVote`, édition stricte, course micro, `closePoll`). Le test déslop ne couvre que `poll-detail` et `poll-list` et sa regex palette ne détecte pas les hex.
- Accessibilité : bons `aria-pressed` sur tuiles ; manquent `aria-pressed`/`aria-expanded` sur filtres/tri, `role="progressbar"` sur barres, `aria-live` après vote ; en-tête de `PollCard` sans `flex-wrap` → risque de débordement à 390 px.

### 3.4 DA et UX — état et refonte Gouache

**Mesure : 0 occurrence de classes/tokens `da-` dans `src/components/sondages` et les pages sondages.** Le module n'a pas commencé la passation Gouache. Violations mesurées :
- **Couleurs en dur** : Discord blurple `#5865F2`, `#2b2d31`, `text-white/90` dans l'aperçu Discord et la modale de clôture (`poll-creator.tsx`, `poll-detail.tsx`), `rgba(...)` de halo par catégorie (`poll-card.tsx:28-45`), `#9ca3af` (`poll-participation-filter.tsx:49`). `RULES.md` cite nommément `#5865F2` comme interdit.
- **Formes slop** : `rounded-2xl/3xl`, `shadow-2xl`, `shadow-cyan-900/10`, `blur-3xl`, `animate-in`, `active:scale-95`, `font-black`, `tracking-widest` dans `poll-creator.tsx` et `poll-card.tsx` (ironie : le verrou déslop ne les scanne pas).
- **Emojis comme icônes de catégorie** dans `poll-category-tiles.tsx:20-25`, `poll-card.tsx:26-45,116` et les embeds (`publish.ts:85-114`) — interdit par `RULES.md`. `poll-detail.tsx:34-45` est passé aux Lucide : bon exemple à généraliser.
- **Deux univers visuels** : fiche sobre (Lucide, tokens, rayons lg/md) vs création bariolée (blur, ombres, dégradés, aperçu Discord sombre figé hors thème clair/sombre).
- En-tête de page : `iconColor="#06b6d4"` en dur, pas de variante `gouache` ni de scène ; le rôle `poll-creator` est créé avec `color: "#06b6d4"`.

**Refonte proposée** (même socle que §2) :
1. Socle `[data-da="wakfu"]` + tokens `--da-*` sur liste, carte, fiche, création, programmes ; zéro valeur en dur, rayons courts, bordures 1,5–1,8 px, grain unique.
2. **Catégories** : icônes Lucide (Lightbulb, Wrench, Calendar, Target, Folder) + une seule teinte sémantique ; retirer les emojis des tuiles/cartes/embeds (l'emoji d'option saisi par l'utilisateur reste du contenu).
3. **Carte de sondage** : question → état (En cours / Terminé) → participation (barres fines, un accent) → échéance ; en-tête `flex-wrap` pour 390 px ; badge « décision validée » uniquement dans la fiche.
4. **Vote/résultats** : option = ligne entière cliquable accessible (`aria-pressed`, `min-h-11`), pourcentage + barre `role="progressbar"`, annonce `aria-live`, mise à jour optimiste sans `router.refresh()` systématique.
5. **Programmes** : tableau sobre, `Dialog` maison au lieu de `window.confirm`, confirmation de suppression.
6. **Bandeau « micro »** : le transformer en bandeau de permission discret (ou le retirer, cf. §3.5) avec avatar du détenteur, échéance en clair et bouton unique ; pas de polling 10 s visible.

### 3.5 « Intérêt du micro » — verdict

Dans le module, « micro » ne désigne **pas d'audio** : c'est le nom imagé du **verrou de droit de création** (`sigilRoleGrant` `poll-creator`, 1 h, cooldown 24 h, un seul détenteur). Aucun `MediaRecorder` ni vocal n'existe dans le module ; seuls les salons vocaux (`PLAN-SALONS-VOCAUX`) parlent de micro au sens audio.

**Verdict sur le verrou « micro »** : **intérêt faible à modéré, mise en œuvre problématique**. Il ajoute :
- une friction disproportionate pour un besoin simple (« qui peut créer un sondage ? ») : il faut prendre un rôle, attendre, le relâcher, subir 24 h de cooldown après une seule prise ;
- un coût caché : polling 10 s × 2 composants, 3 requêtes par appel, notifications/audits, course non atomique, révocation silencieuse par un super-admin ;
- une confusion sémantique (« micro » alors qu'aucun son n'est en jeu) et un rôle créé à la volée avec une couleur cyan en dur.

**Recommandation tranchée** :
- **Option A (recommandée)** : supprimer le verrou temporel et le remplacer par une **permission de rôle claire** (le rôle `poll-creator` permanent, attribué par un admin comme les autres rôles SigilOS, ou `polls:create`), sans polling ni cooldown. Le créneau « un seul créateur à la fois » n'apporte rien : les sondages ne sont pas une ressource rare.
- **Option B (si le côté événementiel plaît)** : garder un verrou **opt-in** mais atomique (transaction + contrainte unique partielle ou `UPDATE ... WHERE` conditionnel), durée 30 min, sans cooldown 24 h, statut poussé en temps réel (SSE/event) au lieu du polling 10 s, et le renommer « Droit de parole » / « Créneau de création ».
- **Audio (réponses vocales)** : **NON en l'état → PARKING**. Cas d'usage faible vs bouton/texte, coût stockage + modération + RGPD (voix = donnée personnelle), accessibilité (transcription obligatoire), pas d'infrastructure audio utilisateur dans le module. Si un jour le besoin est prouvé : note vocale ≤ 30 s attachée à un **commentaire** de sondage (pas à une option), consentement explicite, stockage privé guildé, transcription texte, suppression à la clôture, quota 1/membre/sondage, feature flag.

### 3.6 Lots Sondages

1. **Lot S-1 — Sécurité (P0/P1)** : extraire `processPollVote` ; whitelist + salon + rate limit sur `publishPollEmbed` ; garde d'état + rate limit sur `closePoll` ; transaction/rate limit sur `acquirePollCreatorRole` (ou suppression du verrou, cf. décision) ; vérifier module `polls`/`canViewPolls` sur `getPolls`/`getPoll`/`castVote` ; sortir `autoCloseExpiredPolls` de `"use server"` ; appliquer le module aux votes Discord `poll:`/`datepoll:`. Tests d'action.
2. **Lot S-2 — Bugs fonctionnels** : schéma `updatePoll` (options et champs Discord), transmettre `getPollPublicConfig`, calculer `totalVotes` ou retirer le tri, masquer « Supprimer » au créateur, supprimer le double rate-limit, supprimer `sondages-wip-state.tsx`, `take(200)` cron.
3. **Lot S-3 — Perf & micro** : supprimer le N+1 dates, Map du filtre participation, réduire/supprimer le polling micro, pagination archives/liste, `content-visibility`.
4. **Lot S-4 — DA Gouache + A11y** : migration complète des tokens, icônes, cartes, modale, programmes, responsive 390/768/1024/1440, tests DA étendus.

---

## 4. Module Mini-jeux

### 4.1 Cartographie du flux

Deux jeux, un serveur Socket.IO autonome (`src/server/websocket/server.ts`, 536 l., port 3001, adapter Redis en prod, auth par cookie de session `getToken` l.194-226 → `socket.data.userId`). Le temps réel n'a **aucune route API dédiée**.

| Bloc | Fichier | Lignes (lignes physiques) |
|---|---|---:|
| Guesser serveur | `SigilGuesser/GeoguesserManager.ts` | 337 |
| Guesser room | `SigilGuesser/GeoguesserRoom.ts` | 536 |
| Guesser cartes | `SigilGuesser/WorldMapService.ts` | 262 |
| Actions Guesser | `actions/geoguesser-actions.ts` / `geoguesser-multi-actions.ts` | 131 / 444 |
| Bomb manager / room | `SigilBomb/BombManager.ts` / `SigilBombRoom.ts` | 146 / 928 |
| Actions Bomb | `actions/bomb-actions.ts` | 127 |
| Client Bomb | `components/bomb/BombGame.tsx` + `useBombSounds.ts` | 1 814 + 300 (116 Ko + 13 Ko) |
| Client monde/jeux | `components/worldmap/interactive-map-v2.tsx` | **3 757 l. / 268 Ko** |
| HUD Guesser | `components/worldmap/GeoguesserHUD.tsx` | 138 |
| Widget live | `components/shared/GamesLiveWidget.tsx` | 169 |
| Pages | `mini-jeux/page.tsx` / `mini-jeux/sigil-bomb/page.tsx` | 68 / 32 |
| God | `god/mini-games/page.tsx` / `mini-games-god-client.tsx` | 32 / 580 |

**Sigil-Guesser** : `mini-jeux/page.tsx` exige auth + `canViewMiniGames` + module `minigames`, charge ladder Guesser, ladder Bomb (calculé **jamais passé** au client) et statuts. `MapViewer` charge `worldmap.json` puis `interactive-map-v2` (dynamic). Salon : `createGeoguesserSession` crée `GeoguesserSession` + joueurs en DB, invalide `lobby:guild:{guildId}` ; le socket `geoguesser:room:join` crée une `GeoguesserRoom` **en mémoire** (`Map` du manager) et stocke `socket:{id}:georoom` dans Redis (EX 3600). `startGame` tire les maps **côté serveur** (`WorldMapService.getRandomMaps`), écrit `targetMapIds` en DB ; rounds 30 s, timer serveur 1 s/sync, `handleGuess` recalcule le score serveur (Manhattan, max 100 maps, 1000 pts quadratiques + 250 exact). Fin : persistance `GeoguesserScore` + upsert `GeoguesserRank` en boucle séquentielle ; **solo exclu du Hall of Fame**. Ladder : all_time `bestScore` desc top 10 ; month `groupBy` `_max(score)` depuis le 1er du mois. Un **second ladder Redis global legacy** (`sigilguesser:ladder:v1`, keyé pseudo) coexiste. Mode solo = salon à 1 participant.

**Sigil-Bomb** : `sigil-bomb/page.tsx` n'exige que `auth()` + `user.isMember` — **ni `canViewMiniGames`, ni module `minigames`, ni maintenance**. Salon en mémoire uniquement (`BombManager`, `userToRoom` par userId client). Dictionnaire : `SigilBombRoom.loadDictionary` lit **synchronement** `bomb-dictionary.json` (2,59 Mo / 50 044 mots) + `bomb-dictionary-mixed.json` (4,26 Mo / 323 337 mots) au premier salon, puis déconstruit les mots ≥ 7 lettres. Parties : 2-8 humains ou solo vs bot « Robot Crâ-Mée » (88 % réussite), timer 12 s, validation syllabe/unicité/dictionnaire, vies, mort subite ; `endGame` persiste `BombRank`/`BombScore` en fire-and-forget. **Bug** : les parties solo contre bot sont persistées au ladder Bomb (contrairement à Guesser). Widget live : interroge `geoguesser:room:list` toutes les 5 s **sans `withCredentials: true`** et n'écoute que `gameType: 'guesser'` → ne voit pas Bomb.

### 4.2 Sécurité — constats classés

#### P0 (exploitables immédiatement)

- **P0-A — Identité et guilde WS spoofables** malgré l'auth F-08 : le serveur pose `socket.data.userId` (`server.ts:219`), mais `GeoguesserManager.joinRoom` (`:95-127`) et `BombManager.joinRoom` (`:31-55`) + `SigilBombRoom.join` (`:219-269`) lisent `pseudo`, `userId`, `avatarUrl`, `guildId`, `isSpectator` **fournis par le client**. La « vérification d'isolation » de Guesser compare `room.guildId` à `handshake.query.guildId` (`:96,109`) — deux valeurs client ; Bomb n'a **aucun contrôle de guilde**. Conséquences : rejoindre un salon d'une autre guilde, usurper l'hôte (`GeoguesserRoom.isHost` compare un `userId` client, l.76-82 ; `SigilBombRoom.join` réattribue le socket d'un `userId` existant, l.220-229), prendre la main sur un autre joueur, injecter des scores dans n'importe quelle guilde pour n'importe quel `userId` via `endGame` (`SigilBombRoom.ts:811-844`).
- **P0-B — Scores arbitraires via Server Actions** : `submitBombScore(guildId, userId, score)` (`bomb-actions.ts:10-78`) accepte un score client sans borne ni preuve de partie (et retombe sur `userId` client si `auth()` est vide, l.21) ; `submitGeoguesserScore(guildId, score, avgDistance, isSolo=false)` (`geoguesser-actions.ts:10-82`) accepte aussi le score et la distance du client. Aucun Zod, aucun rate limit. Un membre peut écrire 999 999 au ladder.
- **P0-C — Actions legacy `geoguesser-multi-actions.ts` exposées sans garde** : `getSessionStatus` (l.285-299) **sans auth** renvoie toute la session, `targetMapIds` et les `guesses` ; `getActiveGeoguesserSessions` (l.65-119) **sans auth** renvoie les sessions `LOBBY/IN_PROGRESS` de 24 h avec **tous les scalaires dont `targetMapIds`** ; `joinGeoguesserSession` (l.121-204) ne vérifie jamais `isMember` ; `startGeoguesserSession` (l.206-238) accepte `targetMapIds` du client ; `submitSessionGuess` (l.240-283) accepte `score`/`distance` client sans contrôle de round/état et incrémente `totalScore` à chaque appel ; `advanceSessionRound` sans contrôle d'hôte ; `finishGeoguesserSession` (l.374-402) et `deleteGeoguesserSession` (l.404-417) **sans auth**. Cinq de ces actions sont importées (inutilisées) par `interactive-map-v2.tsx:16-29`.
- **P0-D — Fuite de la réponse Sigil-Guesser** : `GeoguesserRoom.syncState` envoie `currentMapId` dès `IN_PROGRESS` (`GeoguesserRoom.ts:201`) et le client charge `/game-data/hd_maps/${targetMapId}.webp` (`interactive-map-v2.tsx:1557,2605`). Or `worldmap.json` public contient `id → x, y, worldMap` : un joueur lit l'ID dans le frame WS ou l'URL d'image et obtient les coordonnées exactes (+1 250 pts/round). Les listes de sessions exposent aussi `targetMapIds`.
- **P0-E — Injection d'identité dans les ladders DB côté socket** : `guildId` vient de `handshake.query.guildId`/`playerObj.guildId`, `userId` de `playerObj` ; `endGame` écrit directement `geoguesserScore/Rank` (`GeoguesserRoom.ts:412-452`) et `bombRank/Score` (`SigilBombRoom.ts:818-844`). Combiné à P0-A : pollution du ladder d'une autre guilde, crédit d'un tiers, parties multi simulées.

#### P1

- **Validation Zod quasi absente** : seul `GeoguesserGuessSchema` existe (`schemas.ts:42-47`, `x/y` sans bornes) ; `updateSettings` (l.34-44) accepte `maxRounds`/`timePerRound`/`gameMode` non bornés ; `SigilBombRoom.updateConfig` (`:337-370`) fusionne `cfg` brut (vies, timer, dictionnaire, difficulté) ; `BombManager` expose `bomb:restart` **sans contrôle d'hôte** (`BombManager.ts:22`) ; `handleTyping` suppose `text` string et n'a aucun throttle ; `bomb:submit-word` non borné.
- **Isolation guilde des ladders** : `getGeoguesserLadder` (`geoguesser-actions.ts:84`) et `getBombLadder` (`bomb-actions.ts:80`) **sans aucune auth** → top 10 (pseudo, avatar, score) lisible par toute personne connaissant un `guildId`.
- **Maintenance non appliquée côté serveur** : `MiniGameStatus.isEnabled` n'est lu que par l'UI (`interactive-map-v2.tsx:410-414`) ; un jeu « en maintenance » reste jouable par socket/action.
- **Page Bomb trop permissive** (cf. 4.1).
- **Spam `geoguesser:map:report`** : `GeoguesserManager.reportMap` (l.235-315) accepte un `mapId` client sans vérifier que le socket est dans une room/partie, sans rate limit, écrit `PlatformConfig.geoguesserReportedMaps` (tableau non borné) et déclenche notification God + embed Discord → spam Discord/DB depuis un simple socket.
- **Fuite de données Discord** : `SigilBombRoom.syncState` (`:897-913`) diffuse `players` complet dont `discordId` (snowflake) et `userId` à tous, spectateurs compris ; `GeoguesserRoom.syncState` expose `userId` et socket IDs.
- **Rate limit WS** : seul `ws-connect` existe (`server.ts:182-191`) et utilise `socket.handshake.address` : derrière Caddy, l'IP est probablement celle du proxy (clé partagée) — à vérifier en prod (risque de blocage global à 10 conn/min ou d'inefficacité). Aucune limite sur création de salons, `reportMap`, actions de score.
- **Redis non fail-closed** : les ladders renvoient `[]` si Redis down (`geoguesser-multi-actions.ts:420-429`) au lieu de refuser ; `redis.get/set` du manager non protégés.

#### P2

`console.*` dans `GeoguesserManager` (l.19,156,179,278…), `BombGame.tsx:218`, `interactive-map-v2.tsx:265` ; `BombManager.broadcastRoomList` fait `io.emit` global (l.137) + `listRooms` global → salons de toutes les guildes exposés ; `cleanupRoom("TRANSFER")` ne retire pas l'ancien socket/`socketToRoom` (fantôme) ; `getMiniGamesStatus` sans auth ; `updateGeoguesserConfig` sans Zod ; `deleteMapFileAndBlacklist` supprime un fichier dans `public/game-data/hd_maps` du conteneur app alors que le dossier est gitignoré et non monté (l'image VPS n'est pas réellement supprimée) ; `reportMap` envoie `socket.id` dans Discord/notifications.

### 4.3 Performance

- **5,84 Mo de JSON avant de jouer** sur `/mini-jeux` : `map-viewer.tsx:69-74` charge `worldmap.json` (1 559 771 o, 15 002 maps, 591 sous-zones) + `worlds.json` (55 523 o) en `no-cache`, puis `interactive-map-v2.tsx:247-267` charge **inconditionnellement** `harvest-resources.json` (**4 281 801 o**) et `zaaps.json` même si l'utilisateur n'ouvre que l'onglet jeu, + `getOcreDungeonMapIds()` au montage (l.234). Le hub jeux ne devrait pas monter tout `InteractiveMapV2` : extraire `GamesHub` léger hors du monolithe.
- **Bundles lourds** : `interactive-map-v2` importe statiquement `framer-motion` (59 `motion.*`), `socket.io-client`, 12 actions serveur, et dynamiquement Leaflet (`leaflet-map-core` 98 942 o + CSS). Il est aussi servi sur `/carte-du-monde`, donc le bundle **public** embarque le code des jeux. `BombGame.tsx` (116 Ko) importe statiquement `framer-motion` (60 `motion.*`), `sonner`, Radix Dialog, `AtmosphericParticles`, `useSession`, `next/image`. Bon point : `useBombSounds` synthétise tous les sons en Web Audio (0 fichier audio, 300 l.).
- **Dictionnaires Bomb bloquants** : 6,85 Mo de JSON lus en `readFileSync` + `JSON.parse` + déconstruction (~50 000 mots) dans le constructeur de room (`SigilBombRoom.ts:113-207`) → premier salon = blocage de l'event loop WS.
- **Re-renders et ticks** : `geoguesser:state:sync` émis **par joueur chaque seconde** (`GeoguesserRoom.ts:218-241,477-481`) ; le client fait deux `JSON.stringify` comparatifs à chaque tick (`interactive-map-v2.tsx:913-914,991-993`) puis `setTimeLeft` → re-render du composant de 3 757 lignes chaque seconde ; un fallback local `setInterval` décrémente aussi le timer (l.1072-1080).
- **Fuites timers** : `GeoguesserManager.startBlacklistSync` crée un `setInterval` 5 min jamais nettoyé (l.317-336) ; `GeoguesserRoom.endGame` programme un `setTimeout` 30 s non stocké/nettoyé (l.467-472) ; `handleDisconnect` 10 s (l.217-225) ; `BombManager.cleanupRoom` idem (l.86-102) ; `BombGame` 4 `setTimeout` non annulés (l.244-245,288) ; `useBombSounds` ne ferme jamais l'`AudioContext`. Rooms 100 % en mémoire : redémarrage WS = parties perdues ; plusieurs réplicas = Maps locales incohérentes (l'adapter Redis ne synchronise que les emits).
- **Animations** : `BombGame` anime en boucle la bombe (scale/rotate), un laser, le timer (filtre `blur` oscillant, `textShadow`, `blur-[60px]`), sans `useReducedMotion` (0 occurrence dans les jeux) ; 60 `motion.*` dans BombGame, 59 dans interactive-map-v2 ; deux images `/images/sigil-king/incarnations/Roublard.png` de **1,67 Mo chacune** en fond flou (`BombGame.tsx:687-688`).
- **Images Guesser** : `hd_maps` gitignoré absent du worktree (0 fichier local) ; doc : 15 356 fichiers / ~2 Go (~133 Ko/image) ; aucun préchargement du round suivant, aucun `onError`/fallback ni `width/height` dans la vue jeu (`interactive-map-v2.tsx:1557`).
- **Mobile** : timer Bomb absolu 120 px en bas à gauche peut chevaucher footer/input ; `playerPositions` mémoïsé sur `[players.length, state]` seulement (`BombGame.tsx:510`) → positions figées si l'ordre/identités changent à effectif constant ; `<input type="range">` natifs non thémés ; `localStorage` lu sans `try` (l.110-123). Geo mobile : split `h-[45vh]`/`lg:w-3/5`, pas de disposition tactile dédiée.

### 4.4 Fonctionnalités, convivialité, bugs

**Présent** : salons (8 max côté Bomb uniquement ; Guesser l'annonce mais n'impose aucun plafond serveur), solo (Guesser salon 1 joueur, Bomb vs bot), migration d'hôte (Guesser, Bomb), spectateurs (Guesser ; Bomb seulement si partie en cours), partage (Bomb via `?room=` ; **Guesser cassé** : `interactive-map-v2.tsx:3334` copie l'URL sans `sessionId`, impossible de rejoindre par lien), son (Bomb riche ; Guesser sans mute), tutoriel (Bomb seulement), réglages (Bomb vies/timers/dictionnaire/mort subite ; Guesser rounds + mode Normal/Spécial), replay (Geo `handleReplay`, Bomb restart).

**Bugs fonctionnels** : lien « Regarder » Bomb (`interactive-map-v2.tsx:3059` avec `&spectate=true`) non lu par `sigil-bomb/page.tsx` ni `BombGame` → « Regarder » rejoint comme joueur ; widget live aveugle à Bomb ; `event-actions.ts:196` lit `guild:{id}:geoguesser:rooms` alors que le manager écrit `lobby:guild:{id}` (`GeoguesserManager.ts:89`) → ticker muet ; `avgDistance` Geoguesser jamais mis à jour en update (l.438-443) et écrasé par la dernière partie ; `getBombLadder` chargé serveur mais ignoré.

**Manques** : parties privées/mot de passe/invitations ciblées, matchmaking/file, chat intégré et réactions, difficulté progressive, historique consultable des parties (tables `*Score` jamais listées), profils/ELO/MMR, saisons/reset, récompenses de guilde (succès, XP, kamas, quêtes), entraînement/hints, accessibilité clavier (aucune alternative au clic carte Guesser ; 3 `aria-label` dans 3 757 lignes ; 0 `onKeyDown` ; modales Bomb sans `role="dialog"`, focus trap ni Échap), tutoriel Guesser, états d'erreur/réseau, mute Guesser, reconnexion auto après refresh (seulement clic sur le salon), signalement de pseudo/modération.

### 4.5 DA — état hors Gouache et refonte

**Mesure : 0 occurrence de `--da-` dans les fichiers jeux** ; `GeoguesserHUD.tsx:2` et `interactive-map-v2.tsx:2` sont `dark-locked`.
- `interactive-map-v2.tsx` : 25 `backdrop-blur`, 113 `shadow-*`, 36 `rounded-2xl`, 25 `rounded-[…]` (jusqu'à `[3rem]`), 74 couleurs Tailwind (emerald/amber/rose/red/cyan/indigo/yellow…), 16 hex (`#080b12`, `#0a0f18`, `#a78bfa`…), 10 `bg-gradient`, 59 `motion.*`, 18 `<img>`.
- `GeoguesserHUD.tsx` : 18 couleurs (`rose-500`, `amber-500`, `emerald-*`, `zinc-500`), 3 `backdrop-blur`, `rounded-2xl`, 3 `shadow-*`, 5 `animate-*` (pulse/spin), 1 hex.
- `BombGame.tsx` : 11 `backdrop-blur`, 38 `shadow-*`, 21 `rounded-2xl`, 7 `rounded-3xl`, 12 `rounded-[…]`, 10 couleurs, 6 hex (dont `fill="#ef4444"`, `#818cf8`), 60 `motion.*`, 4 `font-[…]` (`font-[1000]`), 14 `animate-*`.
- `GamesLiveWidget.tsx` : `rounded-2xl`, `backdrop-blur-3xl`, ombre arbitraire, `ring-white/10`.
- Typographie « esport/slop » : `font-black italic uppercase tracking-widest` partout ; `<p>` avec `**` littéraux (`BombGame.tsx:1620`) ; emojis comme icônes/statuts (`🔥`, `🌟`, `⚡`, `⚠️`, `🎮`, `👑`, `👀` dans toasts et `event-actions.ts:206`) ; `Roublard.png` 1,67 Mo en fond décoratif ; halos, dégradés, `blur-[120px]`, capsules arrondies répétées, violet `indigo-*`/`#a78bfa` — tous les interdits du skill sont présents.

**DA proposée** (habillage seul, `[data-da="wakfu"]`) :
- **Socle** : tokens `--da-*` uniquement, `#da-rough` sur bords (qualité high), grain racine unique, rayons ≤ 12 px, filets 1,5–1,8 px, pas de blur/dégradé/halo, états `--da-ok` (validé), `--da-acc` (action), `--da-warn` (prérequis).
- **HUD Guesser** : cadre de carte HD type planche encadrée (fond du thème, pas de halo), bandeau « écriteau » Barlow Condensed avec round, jauge de temps linéaire « fil de sève » (remplace le pulse rose), score sur token amber-ink, pastilles joueurs à filet (coche `--da-ok` / attente neutre), résultat en deux « cartes de chronique » (Ton choix / Solution) + tampon de points, bouton Signaler discret (picto Lucide, `--da-warn`).
- **Sigil-Bomb** : table de jeu en bois blanc usé (pas de fond marron), joueurs en jetons de bois nominatifs et pions de vie (picto cœur Dofus officiel, pas de `fill="#ef4444"`), bombe = picto officiel Roublard détouré, syllabe sur écriteau central, chrono en ligne de sève, champ de saisie en ardoise (token surface), explosion = éclat peint sec + secousse brève désactivable (`data-quality="low"` / reduced motion), sons Web Audio conservés mais timbres bois/métal secs et courts, suppression des particules et animations infinies.
- **Panthéon / Arène** : registre relié, cartes à filet unique, rangs en chiffres Barlow, couronne officielle, états vides sobres ; les 3 cartes de jeu (Guesser / Bomb / 3e jeu) au même gabarit.
- **Sons** : un seul moteur `da-sounds` (WebAudio, pas de fichiers), mute persistant, ≤ 2 voix, coupé en `data-quality="low"`.

### 4.6 Audit du classement (ladder)

- **Stockage** : `BombRank`/`BombScore` et `GeoguesserRank`/`GeoguesserScore` (`prisma/schema.prisma:3345-3401`), `@@unique([guildId,userId])`, `@@index([guildId,bestScore])`, scores par guilde ; `GeoguesserRank.avgDistance` jamais recalculé. Plus le ladder Redis global legacy (non isolé guilde, clé = pseudo → collisions et cumul infini).
- **Calcul** : all_time = `bestScore` desc top 10 ; mensuel = `groupBy(userId,userName,userAvatar)` `_max(score)` depuis le 1er du mois. Le mensuel groupe par **champs mutables** : un changement de pseudo/avatar dans le mois peut dupliquer un joueur ; ex-aequo sans tie-break déterministe ; le mensuel mesure le **meilleur score d'une partie**, pas un cumul ; seuls 10 joueurs visibles, sans rang personnel ni pagination.
- **Triche** : cf. P0-B/C/E (scores arbitraires par actions, spoof userId/guildId par socket, solo Bomb compté au ladder, farming du bot, rooms à 2 sockets pour le HoF Guesser).
- **Reset/saison** : aucun reset ni saison ; pas de purge des `*Session` hors suppression de guilde (`guild-scoped-tables.ts:83-109`).
- **Affichage/perf** : Panthéon privé dashboard uniquement (aucun classement public), avatars absents, écritures de fin de partie en boucle N+1 (jusqu'à 8 × ~4 requêtes séquentielles), pas de `revalidatePath` dans le `endGame` socket, `getBombLadder` appelé pour rien au SSR, `groupBy` mensuel sans pagination.
- **Cible** : identité 100 % serveur, scores calculés/validés serveur uniquement (token de partie signé ou persistance exclusivement par le manager), tie-break déterministe (`score desc, createdAt asc, userId asc`), mensuel groupé par `userId` seul avec jointure profil, cumul ou classement clairement défini, solo Bomb hors ladder (ou règle explicite), `avgDistance` recalculée, rang personnel + pagination 50, avatars, saisons optionnelles, fin des N+1.

### 4.7 Sigil-Guesser en public — faisabilité

**Réutilisable** : `/carte-du-monde` (SEO complète : metadata/OG/JSON-LD `WebApplication`, ISR 24 h, `sitemap.ts:39`, `public-routes.ts:14`), overlay public `/overlay/worldmap`, `MapViewer` avec `isPublic`, `WorldMapService`, scoring et images HD, `GeoguesserRoom`, `GeoguesserHUD`.

**Bloque aujourd'hui** : auth obligatoire sur la page (`mini-jeux/page.tsx:20-26`), les actions, et le **handshake WS** (`server.ts:194-226` rejette sans cookie de session) ; dépendance `guildId` (création de session, notifications, ladder, cache Redis `lobby:guild:`) ; identités client non fiables (P0-A) ; fuite `currentMapId`/URL image (P0-D) ; actions legacy publiques (P0-C) ; aucun rate limit par événement ; aucune salle/mode anonyme.

**Ce qu'il faut faire** :
1. **Sécurité préalable obligatoire** (P0-A/C/D) puis **mode public séparé** : socket « public » avec identité session si connectée, sinon **guest signé** (cookie httpOnly aléatoire, sans PII) ; rooms sans `guildId` ou scope `public` validé serveur ; manager/pool de maps identique ; **image du round servie par une route opaque** `/api/games/geoguesser/round/[token]` (token signé éphémère, pas de `mapId` dans le payload ni l'URL), `mapId` révélé seulement en `RESULT` ; `targetMapIds` jamais exposé par une action de lobby.
2. **Anti-abus / rate limit** : quotas par IP et par guest (création de salon 1/min, guess 1/round, report 1/min), rate limit WS par événement (store Redis fail-closed), modération des pseudos (filtre + signalement), plafond de rooms global par IP, durée de vie courte des salons publics.
3. **Leaderboard public** distinct des ladders de guilde (ex. `public_daily`/`public_all_time` par guest pseudonyme, purge/consentement) ; ladders de guilde privés et protégés par auth.
4. **SEO / routes** : route publique dédiée `/sigil-guesser` (ou `/jeux/sigil-guesser`) avec metadata, JSON-LD `Game`/`WebApplication`, canonical, OG dédiée, `sitemap.ts`, `public-routes.ts`, lien depuis `/carte-du-monde` et la landing ; `noindex` sur `/overlay/*` et salons ; **ne pas** embarquer tout `interactive-map-v2` dans la page publique (page légère + `dynamic`).
5. **RGPD** : guest = identifiant aléatoire sans e-mail ni snowflake ; conservation des scores publics bornée (ex. 90 j) et documentée ; suppression possible ; pas de log d'IP en clair.
**Effort estimé** : lot sécurité préalable obligatoire (L0), puis **5 à 8 jours** pour un mode public solo + salons publics simples (hors classement public modéré).

**Pourquoi le pousser en public** : le jeu est déjà jouable sans compte dans son cœur (scoring serveur, maps Dofus, temps réel), c'est le seul module du produit à fort potentiel d'acquisition virale/SEO (« géoguesser Dofus » n'a pas d'équivalent SigilOS), et le public donne un sens au nettoyage sécurité/anti-triche qui profite aussi aux guildes.

### 4.8 Idée d'un 3e mini-jeu innovant

**Données locales disponibles** : `GameItem` (nom, niveau, `typeName`, `priceNpc`, `effects`, `recipe`, `hasRecipe`, `iconUrl`, `itemSetName`, `isDeprecated` — `schema.prisma:2794-2842`), `MonsterStat` (stats/grades/drops/sorts JSON), `Dungeon` (boss, niveau, `mapId`, image, succès), `DofusQuestEntry`, `zaaps.json`, `harvest-resources.json`, icônes `/api/assets-dofus/items/[id]`, helpers `encyclopedia-recipes.ts` (recettes normalisées `ingredients/jobName/resultId`).

**3 concepts évalués** :
1. **« L'Atelier de Kerubim » — Recette mystère** : on affiche l'objet à fabriquer (icône + niveau + métier) et sa recette dont **un ingrédient est masqué**, avec 5-6 icônes candidates ; les joueurs cliquent le bon ingrédient avant le timeout. Données `GameItem.recipe/hasRecipe` + `encyclopedia-recipes.ts` + icônes locales. Mobile natif (tap), pas de clavier, très visuel, réutilise rooms/socket ; effort **M (3-5 j)** ; viral/public bon (défi quotidien « recette du jour ») ; limites : dépend du taux `hasRecipe` et des icônes en prod.
2. **« Le Colporteur de Brâkmar » — Juste prix Dofus** : item affiché (icône, niveau, type, effet vedette) ; chaque joueur place un curseur de prix en kamas, score par proximité logarithmique, puis phase de « mise » (parier sur l'estimation d'un adversaire). Données `priceNpc/level/typeName/effects`. Effort **M-L (4-6 j)** ; potentiel viral/SEO très fort (« le juste prix » format connu) ; limite : `priceNpc` nul sur certains items.
3. **« Le Réseau des Zaaps »** : entre deux positions, estimer le nombre de maps/zaaps ou choisir le zaap intermédiaire optimal ; réutilise Leaflet + `zaaps.json`. Effort **L** ; trop proche du Guesser visuellement, viral moyen.

**Recommandation principale : « L'Atelier de Kerubim »** (différenciant, purement Dofus, mobile-first, aucun asset à créer, s'insère dans l'Arène). **MVP** :
- 10 rounds, 15 s/round, 2-8 joueurs, solo entraînement sans ladder. Catalogue serveur en cache process : `GameItem where hasRecipe=true AND recipe IS NOT NULL AND isDeprecated=false` (projection name, level, recipe, itemSetName, iconUrl), normalisé via `encyclopedia-recipes.ts`, filtré aux recettes à ≥ 3 ingrédients avec icônes.
- Round : tirage recette, 1 ingrédient masqué + 4 distracteurs du même métier/niveau, shuffle serveur. Payload WS : `round`, `resultIconUrl` opaque, `ingredientIcons[]` (sans ID), `timeLeft`, `players` (scores masqués comme Guesser).
- Réponse `recipe:submit` validée Zod (index 0-4, round), score serveur `1000 * temps restant / total` + bonus exact ; tous répondus → `RESULT` 8 s avec révélation nom/ID/prix indicatif ; fin → persistance **additive** (table générique `MiniGameScore` ou `RecipeRank/RecipeScore`, accord migration requis).
- Serveur : `RecipeRoom`/`RecipeManager` calqué sur `SigilGuesserRoom` mais identité issue de `socket.data.userId`, `guildId` validé serveur, Zod partout, rate limit 1 réponse/round, timers nettoyés, maintenance vérifiée, `maxPlayers` appliqué ; état Redis adapter, reconnexion par `userId` authentifié.
- UI : 3e carte dans l'Arène (hub extrait léger), écran lobby/joueurs, plateau « établi » en DA Gouache Wakfu (icônes officielles, pas d'IA), timer/score en tokens, résultat en deux volets, tutoriel 3 étapes, clavier (1-5 + Entrée), `aria-live` sur timer/révélation, `prefers-reduced-motion`.
- Anti-triche : aucune réponse dans le payload (ni ID résultat ni ID ingrédient masqué) ; icônes via proxy signé ou `/api/assets-dofus/items/{id}` n'expose que des IDs, pas la bonne réponse ; score/timer 100 % serveur ; limites par socket et IP ; solo hors ladder ; signalement de recette erronée rate-limité ; tests unitaires de pureté du tirage et du scoring.

**Alternative si l'on préfère l'acquisition pure** : « Le Colporteur de Brâkmar » (juste prix) comme jeu public-first à défi quotidien ; « L'Atelier de Kerubim » reste le meilleur choix de coût/valeur pour un ajout dans l'Arène.

### 4.9 Lots Mini-jeux

| Lot | Contenu | Priorité |
|---|---|---|
| **L0 — Gel & purge sécurité (P0)** | Réécrire/supprimer `geoguesser-multi-actions.ts` (auth, Zod, suppression du ladder Redis global, `getSessionStatus`/`getActive…`/`finish`/`delete`) ; supprimer `submitBombScore`/`submitGeoguesserScore` client-arbitraire (ou exiger un `gameToken` signé émis au `startGame`) ; identité WS depuis `socket.data.userId` + vérification `isMemberOfGuild` et guilde de room côté managers ; ne plus écrire un `guildId`/`userId` client en DB ; retirer `discordId` de `syncState` ; garder `currentMapId` hors de `IN_PROGRESS` + images via URI opaque. | P0 |
| **L1 — Robustesse serveur** | Zod sur tous les events (`join`, `settings`, `config`, `typing`, `submit-word`, `report`), plafond 8 joueurs Guesser, `bomb:restart` host-only, maintenance `MiniGameStatus` appliquée côté serveur, rate limit par événement/IP fail-closed, `logger` partout, nettoyage timers/AudioContext, `reportMap` limité aux joueurs en partie. | P1 |
| **L2 — Auth & pages** | `getGeoguesserLadder`/`getBombLadder` auth + guilde serveur ; page Bomb alignée permissions/module/maintenance ; `getMiniGamesStatus` auth/cache ; ne plus charger `harvest-resources.json` sur le hub jeux ; extraire le hub jeux hors `interactive-map-v2`. | P1 |
| **L3 — Intégrité ladders** | Tie-break déterministe, mensuel par `userId` seul (profil via jointure), cumul mensuel ou règle claire, solo Bomb exclu, `avgDistance` recalculée, pagination/rang personnel, avatars, saison optionnelle, fin des N+1. | P1/P2 |
| **L4 — Fonctionnalités** | Invitation Guesser avec `?room=` (corriger le partage), spectateur Bomb, widget live incluant Bomb + `withCredentials`, chat/réactions, historique de parties, tutoriel Guesser, mute Guesser, accessibilité clavier/ARIA/reduced-motion, états d'erreur, invitations privées. | P2 |
| **L5 — DA Gouache Wakfu** | Habillage seul des 4 surfaces (HUD, Bomb, Arène/Panthéon, widget) : tokens `--da-*` uniquement, zéro hex/palette/backdrop/ombres/animations infinies, sons secs, verrou de test étendu (0 `backdrop-blur`, 0 hex, 0 palette hors tokens). | P2 |
| **L6 — Sigil-Guesser public** | Après L0-L2 : mode invité signé + rooms publiques, route opaque images, SEO dédiée + sitemap + `public-routes`, rate limit/anti-abus, leaderboard public séparé, RGPD. | P2 (valeur produit forte) |
| **L7 — 3e mini-jeu** | MVP « L'Atelier de Kerubim » : catalogue recettes, room/manager, payload sans réponse, UI Arène, tests purs tirage/scoring, migration additive soumise à accord. | P2 |

**Tests existants** : 8 fichiers mentionnent le périmètre, mais **un seul teste le code de jeu** (`tests/unit/worldmap-guesser-source.test.ts`, 3 cas sur `WorldMapService`). **0 test** sur `GeoguesserRoom`, `GeoguesserManager`, `SigilBombRoom`, `BombManager`, les actions, les ladders, les schémas ou l'anti-triche : chaque lot doit livrer ses tests (room pure, scoring, Zod, identité/guildId, non-fuite de `currentMapId`).

---

## 5. Boutons, feedback, notifications, changelog

### 5.1 Inventaire des surfaces mesurées

| Surface | Fichier / montage | Comportement | DA actuelle |
|---|---|---|---|
| Cloche guilde | `top-nav.tsx` → `notification-bell.tsx` | Poll 10 s, 50 non-lues max, filtres, toasts Sonner < 60 s | Tokens produit, `shadow-2xl`, `font-black`, popover hors portée `data-da` |
| Centre notifications | `/dashboard/[guildId]/notifications` → `notifications-client.tsx` | Liste lue/non-lue, filtres, suppression, réponse service | Slop marqué : `font-black italic uppercase`, `rounded-2xl`, `rounded-3xl backdrop-blur-xl shadow-2xl`, `shadow-cyan-900/20`, 6 couleurs de filets |
| Cloche communauté « Créateurs & Dofus » | `top-nav.tsx` → `feed-bell.tsx` | Flux créateurs/Dofus, poll 5 min | `rounded-2xl backdrop-blur-xl shadow-2xl`, icônes Lucide colorées |
| Live | `live-stream-badge.tsx` | Poll 5 min, ouvre Twitch ou modale liste | Deslopé, `rounded-xl`, hex Twitch `#9146FF`, dismiss au survol seulement |
| Bulles d'activité | `activity-toaster.tsx` | Poll 30 s, 6 dernières lignes | `.da-toaster` mais `data-theme="dark"` figé (`AppToaster.tsx:24,41`) |
| Notifications compte | `/espace-visiteur/notifications` → `account-notifications-client.tsx` | 50 max, lu/tout lu, pas de suppression ni pagination UI | Sobre tokens, `rounded-xl`, `GameIcon` ; badge non-lu dans `visitor-nav` |
| **Soutenir SigilOS** | `layout.tsx:186` → `support-orb.tsx` | Lien Ko-fi flottant `fixed bottom-4 right-4 z-40`, masqué public/overlay/worldmap/mini-jeux | Tokens produit hors portée DA, Lucide `Coffee` ; doublon URL dans `galactic-footer.tsx:49` ; coexiste mal avec PWA (`bottom-24 right-6 z-50`) et toasts |
| Créateurs | `CreatorsWidget.tsx` (Ressources), `feed-bell.tsx` | Cartes créateurs, live | `CreatorsWidget` en `.da-creator-*` (Gouache) ; `feed-bell` non |
| Feedback visiteur | `public-header.tsx` / `visitor-feedback-history.tsx` → `visitor-feedback-button.tsx` | Modale 7 catégories, 2000 car., lien salon captures | Tokens corrects, mais emojis comme icônes de catégorie |
| Feedback Dofus | `DofusQuestHub`, `RushTimelineClient` → `QuestFeedbackButton.tsx` | Même modale, contexte étape | Slop : `font-black uppercase`, `rounded-2xl`, `shadow-lg shadow-rose-500/20`, dégradé rouge, `animate-pulse`, emoji 📍 |
| Tracker / God bugs | `god/bugs`, `tracker` → `feedback-tracker.tsx` | God : CRUD/stats/réponse ; membre : tracker global | Tokens, mais `confirm()` natif, emojis de réponse, `AuroraBackground` décoratif |
| Changelog | `changelog-modal.tsx` (layout dashboard), `changelog/page.tsx` | Modale auto à la 1ʳᵉ release, page journal par mois | Modale très slop (halo `blur-3xl`, dégradé, capsules `rounded-full`, `font-black`) ; page sur `UnifiedModuleHeader` non `gouache` |
| Pied de sidebar « Docs · Discord · Maj · Bugs » | `app-sidebar.tsx:888-912` | 4 liens texte, icônes masquées par CSS (`da-wakfu.css:6003`) | Gouache mais libellés cryptiques « Maj »/« Bugs », cibles 44 px OK |
| Panneau MAJ déploiement | `stale-deployment-panel.tsx` | « Nouvelle version déployée », rechargement auto | Slop : `rounded-[2.5rem]`, `backdrop-blur-3xl`, `bg-black/40`, `shadow-2xl`, `font-black` |

### 5.2 Sécurité & fiabilité — constats

#### P0

- **`createNotification` est une server action publique sans contrôle d'appelant** (`notification-actions.ts:1,364-459`) : ni `auth()`, ni rôle, ni vérification que l'appelant peut écrire pour `userId`/`guildId` ; `title`/`message`/`link` non bornés et non validés (seul `imageUrl` est assaini). N'importe qui peut créer une notification arbitraire pour n'importe quel utilisateur avec un lien de hameçonnage, ou saturer la table. Correctif : déplacer le helper dans un module serveur sans `"use server"` (ex. `src/server/notifications/create.ts`), n'exposer que des actions vérifiées, borner Zod (titre 160, message 1000, lien interne commençant par `/`).
- **`getChangelogEntries` / `getChangelogEntry` exposent les brouillons internes** (`changelog-actions.ts:219-263`) : aucune vérification de rôle, `onlyPublic` par défaut `false`, `where` vide → toutes les entrées `isInternal` sont renvoyées. La page God cliente appelle l'action sans paramètre ; la garde du layout God ne protège pas l'action. Correctif : `onlyPublic = true` par défaut, `isSuperAdmin()` requis pour `onlyPublic:false`, Zod sur `id`.

#### P1

- **Fuite inter-guildes du tracker membre** : `getMemberTrackerTickets(guildId, filters)` vérifie l'appartenance puis construit `where` **sans filtre `guildId`** (`god-bugs-actions.ts:377-425`, `feedback-ticket-mapping.ts:180-189`) → agrège tous les signalements de toutes les guildes. La projection masque le pseudo mais laisse `description`, `memberGuildName`, `sourcePage`, `targetSlug` et réponses lisibles par tout membre actif. Scoper par `guildId` (ou décision produit explicite de tracker global + retrait des métadonnées de guilde).
- **`feed-actions`** : `getAggregatedFeed` ne vérifie que `isAuthenticated`, pas `isMember` ; `forceRefresh` déclenche 4 appels externes sans rate limit (`feed-actions.ts:70-117`). Idem `markFeedAsRead`, `getLiveStreamers`.
- **Préférences incohérentes** : l'UI profil expose `objectifs`, `paliers`, `dofus` (`user-settings.tsx:80-81,138-148`) mais `UpdateNotificationPrefsSchema` ne les contient pas (`profile-actions.ts:127-151`) → Zod les supprime, succès renvoyé, réglage jamais enregistré. `createNotification` mappe `SUCCESS` sur `ladder` uniquement et devine la catégorie par mots-clés dans le titre (`notification-actions.ts:66-77,429`) ; beaucoup d'appels passent `SYSTEM_INFO` → non filtrables. Côté compte, un seul interrupteur coupe ensemble changelog et réponses aux signalements (critiques).
- **Notifications de compte incomplètes** : plafond 50 sans pagination (`account-notifications.ts:27-30`, page sans pagination) ; pas de suppression ni filtre ; deep-link changelog toujours vers `/espace-visiteur/notifications` ; pas de cloche hors espace visiteur.
- **Fan-out changelog non idempotent** : lots de 500 max 100 000 comptes, aucun `dedupKey`, retry/republication = doublons, panne au lot N = envoi partiel ; `update` ne notifie pas, `delete` ne purge rien.
- **Tempête de polling** : 3 composants appellent `getUnreadNotifications` toutes les 10 s sur le même écran (`app-sidebar.tsx:104-119`, `notification-bell.tsx:142-146`, `service-reply-modal.tsx:84-98`), sans `visibilitychange` ; `getUnreadNotifications` fait deux `getUserContext` par miss (`notification-actions.ts:149,170`) ; + `activity-toaster` 30 s, `feed-bell`/`live` 5 min, footer 60 s → ≈ **14 actions serveur/min/onglet**. `ActivityToaster` ajoute un `userProfile.findUnique` par membre toutes les 30 s et interroge 4 tables séquentiellement. Centraliser en un provider unique (ou SSE), mutualiser le compteur, pause onglet caché.

#### P2

- **Accessibilité cloche** : lignes en `<div onClick>` non focusables (`notification-bell.tsx:273-277`), filtres sans `aria-pressed`, « Tout lu » ~24 px, badge 9 px ; `handleNotificationClick`/`markAllRead` ignorent l'échec des actions et vident l'état local → pastille disparue à tort. `useEffect(..., [])` sans `guildId` → état périmé si changement de guilde ; popover 350 px sans `max-height`.
- **Centre notifications** : modale de réponse sans `max-h`/`overflow-y` (débordement mobile clavier ouvert) ; `getAllNotifications(guildId, limit=100)` accepte un `limit` client non borné ; `take:50` appliqué avant le filtre RBAC `ADMIN_ALERT` → les alertes admin peuvent chasser les autres.
- **Sécurité légère** : aucune action de notification n'a de Zod/rate limit ; `markChangelogAsSeen` sans borne ; cache `notifs:unread` lu avant contrôle d'appartenance (retrait de guilde visible jusqu'à 10 s) ; `console.error` dans `app-sidebar.tsx:113`.
- **Emojis comme icônes** : `feedback-types.ts` (7 catégories alors que le commentaire annonce 8), `QuestFeedbackButton.tsx:134`, `VisitorFeedbackButton.tsx:130`, `feedback-tracker.tsx:778`. Les modales Radix (cloche, feed, changelog, feedback, centre) ne portent ni `DA_DASHBOARD_SCOPE` ni `.da-modal` → sortent de `[data-da="wakfu"]`.
- **Changelog** : toutes les entrées chargées sans pagination ni filtre ; header non `gouache` ; modale sans lien vers la page complète.
- **Code mort / dette** : `galactic-header.tsx` non importé (blur, lueurs violettes `#a855f7`) ; `NAV_REGISTRY` déclare « Mises à jour » et « Tracker de Bugs » sans groupe visible (accessibles seulement par les liens de pied « Maj »/« Bugs »).

### 5.3 Idées DA concrètes (Gouache Wakfu)

Principes : une seule matière par surface, contours 1,5–1,8 px, `#da-rough` en pseudo-élément seulement, grain racine unique, aucun `backdrop-filter`, aucune ombre molle, pas de texture parchemin/cuir (interdit au skill) → **fiche de registre mate sur planche claire** + **médaillon de cire pictographique** (`--da-amber` / `--da-ok`).

- **Cloche et panneau** : bouton 36 px « cloche » Lucide en `.da-btn` carré `radius 6px`, badge non-lu = pastille carrée 16 px `--da-danger`/`--da-warn`, chiffre tabulaire. Panneau `PopoverContent` porté par `data-da="wakfu" data-block="emeraude"` + `.da-portal`, largeur `min(calc(100vw-2rem), 22rem)`, fond `--da-panel`, bord `--da-ln`, radius `8px 4px 8px 4px`, en-tête « Journal de guilde » en petites capitales + filet de sève, filtres en chips `.da-chip` scrollables, lignes 44 px séparées par filet 1 px, vignette 36 px du vrai asset, état vide `bell-off.png` + phrase unique, bouton « Tout marquer lu » `.da-btn`, lignes en vrais `<button>`.
  Maquette : `[Journal de guilde] (Tout lu ✓)` / `[Toutes 3] [Missions 1] [Donjons 2]` / `[img] Mission validée · il y a 2 min` / pied `Voir le journal →`.
- **Toasts** : garder `.da-toaster`, retirer le `data-theme="dark"` figé de `AppToaster`, un seul toaster pour l'activité et un pour les actions (pas de double toast mission).
- **« Soutenir »** : sortir le widget flottant du contenu des guildes → lien dans `.da-side-foot` à côté de Docs/Discord (picto `Coffee` ou médaillon `--da-amber`), footer public conservé, URL Ko-fi centralisée en une constante. Si un flottant reste : `.da-btn` texte, `bottom: max(1rem, env(safe-area-inset-bottom))`, masqué quand un toast/PWA est visible.
- **Feedback / bug / création** : un seul composant `DaFeedbackTrigger` (variantes `visitor`/`guild`) remplace les deux boutons ; `.da-btn` neutre bord `--da-line`, icône `Bug`/`MessageSquare` Lucide, libellé « Signaler » (pas de dégradé rouge ni pulse). Modale `.da-modal` via `DA_DASHBOARD_SCOPE` ; catégories en grille de cartes planches avec pictos Lucide/officiels (remplacer les emojis de `FEEDBACK_LABELS` par un champ `picto` typé) ; contexte étape en encart `.da-card` mono ; lien captures en `.da-btn` secondaire ; footer `.da-modal-foot`.
- **Changelog / MAJ** : modale `.da-modal` centrée `max-w-2xl`, `max-h-[85dvh]`, sans halo ni verre ; « Sceau de version » (version mono sur mini-planche, catégorie en `.da-chip` avec picto), contenu re-thémé via `--da-*`, bouton « Compris » `.da-btn[data-variant=main]`, lien « Voir toutes les versions » ; page avec `UnifiedModuleHeader gouache` + scène, journal en `.da-card`, filet de sève vertical par mois, filtre catégorie, pagination 20.
- **Sidebar** : renommer « Maj » → « Nouveautés » et « Bugs » → « Signalements », garder les deux liens mais avec pictos visibles (retirer le `svg { display:none }` qui les cache), panneau de déploiement périmé en `.da-modal` simple.
- **Composants à créer / réutiliser** : `DaPopoverContent`/`DaDialogContent` (scope + `.da-portal` + `.da-modal`), `NotificationBell` réécrit, `DaSupportLink`, `FeedbackTypeGrid`, `ChangelogEntryCard` ; réutiliser `DA_DASHBOARD_SCOPE`, `daScopeProps`, `.da-btn`, `.da-card`, `.da-modal*`, `.da-toast`, `.da-chip`, `.da-filters`, `GameIcon`, `DofusUiIcon`, `notification-categories.ts`, `sanitizeNotificationImageUrl`.

### 5.4 Lots Boutons/Notifications

1. **N-1 — Sécurité** : `createNotification` hors `"use server"` + Zod ; `getChangelogEntries/Entry` publics uniquement (`isInternal:false`) et `isSuperAdmin()` pour le reste ; `getMemberTrackerTickets` scopé guilde (ou décision explicite) ; `feed-actions` `isMember` + rate limit.
2. **N-2 — Produit/fiabilité** : compléter `UpdateNotificationPrefsSchema` (`objectifs`, `paliers`, `dofus`, `succes`), catégories explicites à chaque création, séparer préférences changelog / réponses signalements, pagination + suppression + deep-links compte, `dedupKey` fan-out.
3. **N-3 — Perf** : poller unique partagé (ou SSE), pause onglet caché, supprimer le double `getUserContext`, rollback de la pastille en cas d'erreur.
4. **N-4 — DA** : cloche, centre, feed, modale changelog, `QuestFeedbackButton`, panneau déploiement au socle `.da-*` ; portée DA sur les Radix ; emojis fonctionnels remplacés ; `AppToaster` thème clair ; « Soutenir » dans le pied de sidebar ; tests DA étendus.

---

## 6. Documentation

### 6.1 Verdict et architecture réelle

Le système n'est pas unifié : **catalogue HTML de secours dans `src/` + source réelle `DocPage` en base + pages Markdown non rendues + doc développeur exposée aux membres + coque visuelle sans DA Gouache**.

| Corpus | Emplacement | Volume | Public |
|---|---|---:|---|
| Doc projet / dev | `docs/**/*.md` | 86 fichiers, 20 151 l., 2,33 Mo | dépôt uniquement |
| Catalogue produit de secours | `src/lib/docs-catalog.ts` (`OFFICIAL_DOCS`) | **32 fiches, 1 573 l. fichier, 103 671 car. de contenu, 9 879 mots** | 1 PUBLIC · 16 MEMBER · 15 ADMIN |
| Source réelle annoncée | `Prisma.DocPage` (`schema.prisma:2152-2168`) | schéma seul, pas de seed/sync | édité via `/god/docs` |
| Code du système docs | 19 fichiers | 4 587 lignes | — |
| Tests docs | 9 fichiers | 68 tests, 918 lignes | — |

Contradiction directe avec `docs/agents/rules/04-docs.md:13-17` : la règle interdit tout HTML de doc produit dans `src/`, alors que `docs-catalog.ts` en contient **103 671 caractères** (fallback mais bien dans `src/`). Le code du catalogue contient aussi des **contenus factuellement faux** :
- fiche `planning` (`docs-catalog.ts:742-760`) : créneaux « Après-midi 14h-18h, Soirée Prime 20h30-23h30, Nocturne 23h30+ » — **n'existent pas** dans le module (06-12/12-18/18-00/00-06) ;
- fiche `worldmap` (`:763-781`) : « carte vectorielle », « bateaux, foreuses », `<figure>` vide — ne correspond plus au module (tuiles HD, Leaflet, tuiles 3.8) ;
- fiche `mini-jeux` (`:784-798`) : décrit un « Blindtest Musical », un « Quizz Lore » et des « Devinettes d'Objets » — **aucun de ces jeux n'existe** (le module contient Sigil-Guesser et Sigil-Bomb).

**Dérive entre référentiels** : `OFFICIAL_DOCS` 32 slugs vs `MODULE_ROUTES` 34 (5 absents du catalogue : `members`, `calendar`, `sondages`, `signalements`, `admin-sondages-programmes`) ; `MODULE_DOC_COVERAGE` 29 clés / 34 slugs dont 12 absents du catalogue ; `DOC_META_REGISTRY` 31 entrées dont 3 absentes ; **19 `docSlug` utilisés dans les pages dashboard, 6 absents du catalogue** (`commandes-discord`, `admin-pilotage`, `admin-sondages-programmes`, `kamas`, `sondages`, `signalements`), dont 4 ni catalogue ni couverture → drawer vide/en erreur si la base ne les contient pas. `TOUR_PHASE_TO_DOC_SLUG` : 36 phases, 3 slugs absents. `getAllDocs` et `getSearchableDocs` **n'incluent jamais `OFFICIAL_DOCS`** : seule `getDocBySlug` fait le fallback (`doc-actions.ts:38-103`) → sur base vide/partielle, le hub, la sidebar et la recherche sont vides. `src/config/docs-mapping.ts` est du **code mort** (aucun appelant, anciens chemins).

**Couverture dashboard** : 73 `page.tsx` sous `src/app/dashboard/[guildId]` ; **34** appellent directement une aide (`ModuleHelpActions`, `ModuleTourReplayButton`, `useDocDrawer`), **39** n'ont aucun appel direct (dont `defis`, `encyclopedie`, `profile`, `admin/modules`, `admin/logs`, `admin/validation`, `marche/*`, `notifications`, `changelog` ; quelques pages délèguent à un composant enfant).

### 6.2 UX/UI et DA — constats

- **0 occurrence** de `data-da="wakfu"`, `da-grain` ou `da-public` dans `src/app/docs/**`, `src/components/doc/**`, `src/app/god/docs/**`. Seule la couche `.registre` est utilisée.
- `/docs` (hub) : grille de panneaux `reg-panel` avec listes de titres, sans scène, sans illustration, sans parcours « commencer ici » ; commentaire assumé « pas de hero, pas d'orbe ». La page article a une bonne structure (fil d'Ariane, date, sommaire ≥ `xl`, chips TOC, progression, pagination) mais reste **registre gris** : aucun visuel d'en-tête, aucune scène, aucun bloc « en 30 secondes », aucune FAQ structurée, **un seul `<a>` sur 32 fiches** (pas de liens croisés).
- **Drawer** (`doc-drawer.tsx`) : 2 `backdrop-blur` (l.124,134), `rounded-2xl` (l.226), 13 classes de couleur en dur (`amber-*`, `teal-*`, `text-white`), `shadow-2xl`, badge Staff ambré, CTA « Guide complet » teal. `doc-content.tsx:251,275` : `bg-black/85`, `backdrop-blur-md`, `shadow-2xl`. Interdits explicites de `RULES.md` § UI et du skill Gouache.
- `/god/docs` : titre `text-5xl md:text-7xl` dégradé `from-success via-success to-success`, pilule `rounded-full` — incohérent avec le déslop God revendiqué.
- **Recherche cassée** : `DocsSearch` charge `getSearchableDocs()` **sans `guildId`** ; or `getSearchableDocs` filtre `accessLevel = "PUBLIC"` pour tout non-admin (`doc-actions.ts:179-185`) → un membre authentifié ne cherche que dans **1 fiche PUBLIC sur 32**, alors qu'il en voit 17. Recherche fonctionnellement inutile.
- **Navigation mobile absente** : barre de recherche + sommaire de catégories dans un `<aside class="hidden lg:block">` (`docs/layout.tsx:139-191`) ; aucun menu docs < 1024 px.
- **Contenu** : `DocContent` fait uniquement du post-traitement HTML (`dangerouslySetInnerHTML` après `sanitizeHtml`), **aucun parseur Markdown** ; or `/docs/developer-guide` et `/docs/intro` passent du Markdown brut (`#`, `##`, ```, `|`) à `DocContent` → s'affiche littéralement. `docs-catalog.ts` contient **22 `<figure>`, dont 17 sans image** (légendes orphelines) et **29/32 fiches sans aucune image** ; **35 emojis-icônes** sur 12 fiches ; 18 tableaux dont **8 dépassent 2 colonnes** (contrainte drawer 2 colonnes / 340 px). Le split `<!-- MORE/EXTENDED -->` du drawer n'existe dans aucune fiche → le CTA « Guide complet » ne s'affiche jamais.
- **Contenu « doc de code »** : le catalogue est majoritairement rédigé pour les membres (0 `<pre>`, 0 `src/`, 0 `Prisma`, 9 879 mots) MAIS `/docs/developer-guide` (accessible à tout membre connecté) explique « 1 dossier = 1 page », `src/app/docs/...`, `npm run build`, avec blocs de code et Markdown cassé ; `/docs/intro` est « Documentation en cours de rédaction ». Des fiches membres exposent des permissions techniques (`success:view`, `challenges:manage`, `market:trade`, `/w Pseudo`) et `admin-api-keys` parle API REST/Bearer Token/scopes à des admins de guilde. Pas de niveau `DEV`.
- **Mensonge de fraîcheur** : le fallback fixe `updatedAt: new Date()` (`doc-actions.ts:59`) → chaque fiche affiche « Mis à jour aujourd'hui ».
- **Scroll des onglets `.guide-tabs`** : `window.scrollTo` (`doc-content.tsx:195-196,217-218`) alors que `/docs` défile dans `#docs-main-scroll` → saut cassé.

### 6.3 Accès et sécurité

Bons points : `/docs` exige session + guilde dans le layout ; `robots.ts` bloque `/docs/` ; `/god/docs` et les mutations sont gardés ; rendu/import passent par `sanitizeHtml` (DOMPurify), pas de XSS direct trouvé.

Problèmes :
1. **P0 — RBAC trop large sur les docs ADMIN** : `getDocBySlug` autorise ADMIN si `ctx.canViewAdminDocs` **ou `ctx.canManageTickets`** (`doc-actions.ts:75`) → un staff `staff:tickets` seul lit toutes les fiches ADMIN par URL/drawer alors que `getAllDocs` les masque.
2. **P0 — Contrôle MEMBER faible au niveau action** : `getDocBySlug`/`getAllDocs` n'exigent que `ctx.isAuthenticated`, pas `ctx.isMember` ni l'appartenance guilde ; la garde « session + guilde » n'est que dans le layout → un appel direct d'action par un connecté sans guilde lit les fiches MEMBER.
3. **P1 — Guildes ignorées sur la page article** : le layout passe `guildId` mais `[...slug]/page.tsx:34-38` appelle `getDocBySlug(docSlug)`, `getAllDocs()`, `getUserContext()` **sans `guildId`** → fiche scopée guilde absente/inaccessible.
4. **P1 — Pas de Zod ni rate limit** sur `saveDoc`, `deleteDoc`, `createMissingModuleDocsAction` (`doc-actions.ts:227-411`) ; `saveDoc` en update ne gère pas la collision de slug ; `accessLevel` Prisma par défaut `PUBLIC` (fail-open) alors que `saveDoc` force `MEMBER`.
5. **P2** : `sanitizeHtml` force `target="_blank"` sur tous les liens ; tests docs essentiellement des assertions de chaînes dans les fichiers source, aucun test de rendu/RBAC recherche/XSS hostile/DA.

### 6.4 Refonte proposée (contenu + DA)

**Principes** : la base `DocPage` est la **seule source de vérité** ; le fallback `docs-catalog.ts` disparaît de `src/` (seed/migration explicite si besoin) ; chaque fiche est **réécrite par module** à partir du comportement réel (vérifier les captures et les libellés actuels), avec un squelette imposé.

**Squelette d'une fiche** : chapeau « En 30 secondes » (3 puces) → 3 à 5 étapes numérotées `.steps` (une action par étape, chemins de clics `Paramètres ▸ Rôles ▸ …`) → un encadré « À retenir » → FAQ `<details>` → « Ouvrir le module » → précédent/suivant → 3 guides liés. Tableaux 2 colonnes max dans le drawer. Aucune icône-emoji ; pictos Lucide ou assets officiels du jeu. Zéro identifiant de permission dans les fiches membres (réserver aux fiches staff/admin ou réécrire en langage admin). Zéro mention d'outils d'exploitation (`src/`, God, Prisma, migrations) côté guilde.

**Hub `/docs` — « Le cabinet du chroniqueur »** : scène Gouache originale en bandeau (bureau de guilde vu de trois quarts, registre ouvert, fil de sève, lumière latérale ; voile de lisibilité ; aucune œuvre Ankama), `da-landing-kicker` « Centre d'aide », H1 Barlow Condensed, chapeau 2 lignes, recherche pleine largeur + 3 raccourcis « Démarrer / Mon module / Administration », section « Par où commencer » (3 cartes horizontales), puis 4 catégories en panneaux `--da-panel`, filets 1,5 px, une ligne par guide (picto + titre + public + temps de lecture), compteur « 3 guides lus / 17 ».

**Article `/docs/[slug]`** : en-tête fil d'Ariane, catégorie en `--da-acc-ink`, H1, méta (temps de lecture, mise à jour réelle, badge Membres/Staff) ; sommaire sticky ≥ `lg`, chips scrollables en dessous ; barre de progression `--da-acc` ; étapes `.steps` ; encadré « À retenir » ; FAQ ; « Ouvrir le module » + pagination + guides liés.

**Drawer de module** : panneau latéral opaque `--da-panel` (pas de glass/blur), en-tête picto + titre, pas la fiche entière : 3 étapes contextuelles + appel « Guide complet » vers `/docs/[slug]` ; hauteur `100dvh`, largeur `min(100vw, 34rem)`, coins 12 px, liseré `--da-outline` au lieu d'ombre.

**Illustrations** (skill `illustrations-gouache`, WebP sans métadonnées, aucun artwork Ankama, aucune icône IA) : « Cabinet du chroniqueur » (hub), « Table de guilde » (Communauté), « Établi de l'artisan / marché » (Outils), « Salle du conseil » (Administration), « Registre et fil de sève » (états vides/progression). Les icônes fonctionnelles restent Lucide/assets officiels.

### 6.5 Lots Documentation

1. **D-1 — Sécurité & vérité (P0)** : fermer `/docs/developer-guide` et `/docs/intro` aux membres (déplacer le guide dev dans `/god/docs/guide` ou la doc projet) ; réparer la recherche (`getSearchableDocs` même règle que `getAllDocs` + `guildId` + fallback) ; retirer `canManageTickets` des docs ADMIN ; exiger `isMember` + appartenance guilde pour MEMBER ; passer `guildId` sur la page article ; `onlyPublic` fallback réel.
2. **D-2 — Assainir le corpus** : supprimer le HTML `OFFICIAL_DOCS` de `src/` (ou en faire un seed explicite hors `src/`) ; réconcilier 32 fiches / 34 slugs / 34 routes / 31 métadonnées ; créer ou retirer les 6 slugs manquants ; supprimer `docs-mapping.ts` ; retirer les 17 `<figcaption>` orphelines, les 35 emojis-icônes, les permissions techniques des fiches membres ; réécrire `admin-api-keys` ; `updatedAt` réel ; corriger le scroll des onglets ; navigation docs mobile visible ; `accessLevel` par défaut `MEMBER` côté Prisma (migration à valider).
3. **D-3 — Couverture** : ajouter `ModuleHelpActions` aux ~39 pages sans aide directe (au moins les modules utilisateurs : `defis`, `encyclopedie`, `profile`, `marche/*`, `missions/manage`, `notifications`, `changelog`) ; mutualiser `phase → slug` ; tester chaque `docSlug` référencé contre le catalogue/DB (test de couverture).
4. **D-4 — DA Gouache** : `[data-da="wakfu"]` + `da-grain` + `da-public` sur la racine docs ; migrer hub, article, drawer, `/god/docs` vers `--da-*` (supprimer les 13 couleurs en dur, blur, ombres, `rounded-2xl`) ; scènes Gouache ; vérification 390/768/1024/1440 clair/sombre ; garde `tests/unit/docs-da.test.ts` (0 `backdrop-blur`, 0 hex, 0 `rounded-2xl`, 0 emoji-icône dans `src/components/doc` et `src/app/docs`).
5. **D-5 — Éditeur & tests** : Zod bornés + rate limit + audit sur `saveDoc`/`deleteDoc`/`createMissingModuleDocsAction`, gestion de collision de slug en update ; tests de rendu `DocContent` (Markdown interdit, ancres, tables), RBAC `getDocBySlug`/`getSearchableDocs`, import HTML hostile (`<iframe>`, `onerror`, `javascript:`), responsive/DA.
6. **D-6 — Modèle éditorial** : imposer le squelette (30 secondes, étapes, à retenir, FAQ, liens), lecture estimée, retour « Ce guide vous a-t-il aidé ? », analytics simple de consultation (sans PII).

---

## 7. Plan d'action transversal et arbitrages

### 7.1 Séquence recommandée (respecte « 1 lot = 1 branche = 1 PR → dev »)

| Ordre | Lot | Module | Priorité | Taille | Dépend de |
|---|---|---|---|---|---|
| 1 | **M-0** Mini-jeux sécurité (identité WS, scores serveur, fuite map cible, purge actions legacy) | Mini-jeux | **P0 prod** | M | — |
| 2 | **S-1** Sondages sécurité (usurpation vote, whitelist embed, gardes, micro atomique) | Sondages | **P0 prod** | M | décision D-B pour le micro |
| 3 | **N-1** Notifications/changelog : `createNotification` privé, brouillons internes, tracker scopé | Boutons/Notifs | **P0 prod** | M | — |
| 4 | **W-1** Carte du monde : alléger (harvest minifié/split, jeux hors bundle carte, caches bounties/ocre) | Carte du monde | P0 perf | M | — |
| 5 | **P-1** Planning : DTO léger + pré-index + pagination/virtualisation | Planning | P1 perf | M | — |
| 6 | **W-2** Socle DA `MapOverlayPanel` + harmonisation Avis/Archi/Récolte/Tuile/Donjon + landings unifiées | Carte du monde | P1 DA | L | W-1 |
| 7 | **W-3** Onglet Quêtes par tuile HD + onglets Récolte/Zaap + action bornée + public durci | Carte du monde | P1 produit | L | W-2, mesure couverture `mapId` |
| 8 | **P-2** Planning dates flexibles (créneaux horaires, absences multiples, overrides/reset, ISO week-year, Zod/RL) | Planning | P1 produit | L | décision D-A |
| 9 | **D-1** Docs : sécurité, recherche, suppression pages Markdown, slug coverage | Documentation | P1 | M | — |
| 10 | **M-1** Mini-jeux robustesse + ladders + fonctionnalités (L1→L4, §4.9) | Mini-jeux | P1 | L | M-0 |
| 11 | **M-2** Sigil-Guesser public | Mini-jeux / SEO | P1 | L | M-0/M-1, W-2, décision D-C |
| 12 | **S-2/S-3** Sondages bugs + perf + décision « micro » | Sondages | P2 | M | décision D-B |
| 13 | **N-2/N-3** Notifications préférences, pagination, poller unique, dédup | Boutons/Notifs | P2 | M | — |
| 14 | **M-5 / P-3 / S-4 / N-4 / D-4** Passation visuelle Gouache (Mini-jeux, Planning, Sondages, Notifications, Docs) | DA transversale | P2 | L | scènes Gouache |
| 15 | **M-7** 3e mini-jeu « L'Atelier de Kerubim » (MVP, public possible) | Mini-jeux | P2/P3 | L | cadrage §4.8 |

### 7.2 Décisions produit à trancher avant de coder

- **D-A — Planning** : normaliser les disponibilités en tables (`AvailabilitySlot` + `ProfileAbsence`) ou garder le JSON borné v2 ? (migration additive à valider selon `prisma-change`). Créneaux : 4 quarts actuels enrichis de plages horaires libres (2 h par pas ?) ?
- **D-B — Micro sondages** : Option A (supprimer le verrou, rôle permanent) ou Option B (verrou atomique 30 min, sans cooldown 24 h) ? Audio vocal : parking confirmé ?
- **D-C — Sigil-Guesser public** : salons publics globaux (hors guilde) vs parties privées par lien ? Un leaderboard public global + un classement par guilde ? Qui modère les pseudos/avatars publics ?
- **D-D — Carte du monde / Quêtes** : afficher les quêtes à tous (public) ou seulement les quêtes « Dofus/Rush » ? Lien vers les guides publics ou fiche interne uniquement ?
- **D-E — Documentation** : supprime-t-on `OFFICIAL_DOCS` du dépôt au profit d'un seed `DocPage` (préféré) ou garde-t-on un catalogue versionné hors `src/` ? Rôle du niveau `DEV` (page `/god/docs` séparée ou pas) ?
- **D-F — Notifications** : le tracker de bugs membre reste global (assumé) ou devient par guilde ? « Soutenir » reste un flottant ou rejoint le pied de sidebar ?
- **D-G — Mini-jeux** : le 3e jeu est-il guilde-first (« L'Atelier de Kerubim » dans l'Arène) ou public-first (« Le Colporteur de Brâkmar », juste prix, défi quotidien) ? Le Guesser public : salons publics globaux + guests signés, classement public séparé, modération des pseudos ?

### 7.3 Ce qui n'a PAS pu être mesuré dans ce worktree (à faire en bêta, lecture seule)

- Nombre de lignes `DofusQuestEntry` avec `mapId IS NOT NULL` et objectifs `contentJson` porteurs d'un `mapId` (couverture réelle de l'onglet Quêtes).
- Poids réel des réponses réseau du planning sur la guilde de test à 105 membres (payload `getGuildMembers`, durée Discord `fresh: true`).
- Lighthouse / p95 réel de `/carte-du-monde` (mobile 4G) avant/après allègement, et taille des chunks Next de `interactive-map-v2`.
- Captures navigateur 390 / 768 / 1024 / 1440 clair/sombre des surfaces non migrées (cette étude est statique).
- Contraste AA recalculé sur les composants Gouache à créer.

---

## 8. Addendum — 29/12/2026 (réponses complémentaires)

### 8.1 Sigil-Guesser : anti-triche sans casser le jeu

Le jeu reste **exactement le même** : on affiche la même tuile HD, le joueur clique la même position sur la carte du monde, le même scoring tombe. Seules les « plaques d'immatriculation » changent :
- pendant la partie, l'image est servie par une URL opaque à usage unique (ex. `/api/games/geoguesser/round/<token>.webp`) qui renvoie **le même fichier** `/game-data/hd_maps/<id>.webp` ; le navigateur ne voit plus l'identifiant de la carte ;
- le serveur n'envoie plus `currentMapId`/`targetMapIds` pendant le tour ; il ne révèle la carte et les coordonnées qu'à l'écran de résultat (comme aujourd'hui) ;
- les listes de salons actifs ne contiennent plus `targetMapIds` ; le solo non plus.
La reconnaissance visuelle de la tuile par un joueur expérimenté (ou une recherche d'image inversée) reste le jeu, pas une faille : on supprime juste le raccourci « ouvrir F12, lire le numéro, chercher la coordonnée », qui ne demande aucune connaissance de Dofus.

### 8.2 Prod, stockage et capacité bêta + prod

- **Pas de doublement** : `docker-compose.prod.yml` monte le **même dossier hôte** `/home/sigiladmin/SigilOS/public/game-data` dans `app-prod`, `app-beta`, le worker et Caddy (`/srv/game-data:ro`). Mesure locale : **2,11 Go** (`hd_maps` 2 Go / 15 585 fichiers, `tiles` 0,06 Go / 16 695 fichiers, le reste en JSON). Disque VPS 96 Go, dernière mesure documentée **34/96 Go** (~60 Go libres). Aucune « remap complète » à refaire pour la prod : le dossier est déjà là, `sync-assets.sh prod` ne fait qu'un delta.
- **À surveiller** : le dossier partagé implique que toute curation God (`ignored-*.json`, `hidden-map-zones.json`) ou tout nouvel asset poussé pour la bêta est immédiatement visible en prod (et inversement). Les volumes `assets-dofus`, uploads, DB et Redis sont, eux, séparés par environnement. Pour isoler un jour la curation, il faudrait deux dossiers ; pas nécessaire maintenant.
- **Bêta + prod en même temps** : c'est déjà l'architecture prévue (2 apps à 1,5 CPU / 2 Go chacune, 2 DB, 2 Redis 512 Mo, 1 Caddy partagé). Les points de contention sont : builds/pulls/migrations (pics CPU), les crons et le WS (rooms en mémoire), la bande passante si un jeu public grossit. Un seul VPS = point unique de panne (un reboot coupe les deux, déjà documenté). Avant ouverture : lire God → Système & Infra en direct (CPU/RAM/disque) et ne pas déployer bêta et prod en même temps.
- **« Cutting-edge » ?** Socle solide et pragmatique : Caddy sert 2 Go d'assets sans passer par Node, compression zstd/gzip, rate-limit par IP, images GHCR, Redis borné, sauvegardes R2, monitoring. Pas cutting-edge sur : `Cache-Control: no-cache` appliqué à **toutes** les images `/game-data/*` (y compris les 15 585 tuiles HD immuables → revalidation inutile ; garder `no-cache` pour les JSON, passer les images à `immutable` avec nom/version), JSON non minifiés (`harvest-resources` 4,18 Mo → 1,17 Mo), gros bundles JS, polling 10 s. Trois quick wins suffisent avant ouverture sans tout refondre.

### 8.3 Audit game design — Sigil-Bomb

**Ce qui est déjà bon** : sons synthétisés en Web Audio (0 fichier audio), tutoriel, réglages (vies, temps/tour, mort subite, 3 modes de dictionnaire), bot avec simulation de frappe, vies + alphabet bonus, historique des 5 derniers mots, preview de frappe adverse, écran de fin. Bonne base.

**Dictionnaires (mesuré)** :
- **Dofus** : 50 044 mots, moyenne **12,4 lettres**, **25 984 mots ≥ 12 lettres (52 %)**, composés concaténés sans espaces (`LARVEBLEUE`, `NANAMOCHEQUIRIT`, `DOFUSANSLECHOUQUE`, `RESTAURATIONMOBILENOIRE`) ; catégories : Objet 20 673, Sort 12 541, Monstre 7 485, PNJ 5 196, Quête 3 646, Challenge 503. Beaucoup d'entrées sont des noms propres/artefacts (`SEUG`, `XAN`, `GON`, `OLPA`). La déconstruction (`buildDeconstructions`) ne couvre qu'une partie des composés et peut produire des découpages douteux.
- **Mixte / FR** : 323 337 mots, moyenne 10,2, **93 545 mots ≥ 12 lettres**, avec conjugaisons rares et archaïsmes (`DESENDETTASSIEZ`, `REMPLOYASSENT`, `RENGORGERAIENT`). En jeu, « Mixte » et « FR » se ressemblent (l'un ajoute Dofus) ; les deux acceptent des mots que les joueurs ne connaissent pas → contestations et sentiment d'injustice.
- **Performance dico** : `dict.includes(glueWord)` est un scan linéaire de 50 000 à 373 000 chaînes à chaque mot soumis ; `generateSyllable` fait `dict.some(...)` en boucle (jusqu'à 100 essais) à chaque tour ; le bot reconstruit un `Set` de 50 000 mots et filtre 373 000 mots à **chaque** tour ; premier salon = `readFileSync` + `JSON.parse` synchrone de **6,85 Mo**. Sur plusieurs salons simultanés, cela bloque l'event loop WS.
- **Syllabes** : tirage aléatoire d'une sous-chaîne de 2-3 lettres dans un mot aléatoire, sans pondération (peut tomber sur des syllabes imprononçables ou très rares), sans mémoire des syllabes déjà vues ni difficulté progressive.

**Jouabilité / règles** :
- Seul score = **nombre de mots trouvés**. Pas de points par longueur, rapidité, combo, mot Dofus, ni pénalité ; le timer **repart à plein à chaque tour** (pas de bombe qui se transmet avec le temps restant) → la stratégie dominante est de taper le mot le plus court et commun possible.
- 3 vies, bonus vie si les 26 lettres de l'alphabet sont utilisées (très long à atteindre), mort subite uniquement à 2 survivants après 20 échanges (temps −30 %). Pas de montée en difficulté avant, pas de manche thématique, pas de handicap/avantage, pas de sabotage.
- Bot à 88 % de réussite quelle que soit la difficulté ; le solo contre bot est **compté au classement** ; « Dofus strict » est très dur pour un joueur casual, « FR/mixte » devient un jeu de dactylo.
- Durée : 8 joueurs × 3 vies × 12 s + transitions ≈ plusieurs minutes, potentiellement long sans courbe de tension ; pas de round court « meilleur des X ».

**UX / accessibilité / visuel** : le tutoriel existe mais contient du Markdown littéral (`**Vie Bonus**`) ; sliders natifs non thémés ; les modales sont des `motion.div` sans `role="dialog"`, focus trap ni Échap ; pas de `useReducedMotion` (animations infinies bombe/laser/timer) ; pas de bouton mute global côté Guesser ; mobile : clavier qui recouvre l'écran, timer 120 px en bas à gauche ; visuel « esport sombre » hors Gouache (11 `backdrop-blur`, 38 `shadow-*`, 30 `rounded-*`, emojis, deux fonds `Roublard.png` de 1,67 Mo).

**Scalabilité / durée de vie** : rooms en mémoire (perdues au redémarrage WS, non réparties entre réplicas), pas de saison ni reset, pas de défi quotidien, pas de stats historiques consultables, pas de modes thématiques, pas de récompenses de guilde. Le jeu est amusant 2-3 soirées puis répétitif si rien n'évolue.

**Cible « grand jeu » (proposition)** :
1. **Game design** : garder 2 modes clairs — *Classique* (mots FR courants, 4-9 lettres, difficulté par fréquence) et *Dofus* (lexique nettoyé, sans composés collés, avec indices catégorie/zone). Ajouter score = base + bonus longueur/rapidité + bonus mot Dofus, combo de série, et une **bombe qui se transmet avec le temps restant** (la tension monte vraiment) ; garder la mort subite comme accélérateur. Rounds courts « premier à 2 manches » ou élimination.
2. **Dictionnaires** : générer hors ligne deux corpus propres (FR fréquent par paliers, Dofus tokenisé) + index précalculés au boot (`Set` validation, `Map syllabe → mots triés par fréquence, Map métier/catégorie`, longueurs) ; charger en asynchrone une fois ; zéro scan linéaire par tour.
3. **Longévité** : saison mensuelle, défi « syllabe du jour » (seed partagé), thèmes hebdo (monstres / sorts / zones), badges et stats de profil, classement guilde + rang personnel, historique des parties, invitations/parties privées.
4. **Motion design / audio** : passe « game feel » 100 % client (jetons, écriteau, jauge fil de sève, tampon « validé », éclat peint, secousse courte, haptique, sons Web Audio secs), `prefers-reduced-motion`, qualité basse pour overlay, sans 3D ni vidéo. Le VPS ne fait que recevoir un événement par réponse/tour (timer calculé côté client depuis `endsAt`), donc aucune charge serveur supplémentaire.
5. **Skills à formaliser** : créer une fiche/skill « mini-jeux SigilOS » (boucle de jeu 30 s, courbe de tension, feedback à chaque action, lisibilité, accessibilité, budget perf, anti-triche, ton Dofus) et l'appliquer aux 3 jeux ; le lot DA/preuve reprend les règles du skill `sigilos-da-wakfu`.

