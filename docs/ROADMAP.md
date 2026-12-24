# 🗺️ ROADMAP — SigilOS (feuille de route unique)

> **Rôle unique.** Ce fichier porte le **backlog** ET **l'ordre**. Une ligne = un chantier.
> **Règle d'or.** 1 rang = 1 lot = 1 branche = 1 PR → `dev`. On merge avant d'ouvrir le suivant.
> **Mémoire.** 6 dernières sessions : `docs/agents/activeContext.md`.
> Historique complet (171 blocs) : `docs/agents/journal-sessions-2026.md` — **à la demande**, jamais au démarrage.
> **Tenue.** Un chantier livré quitte le tableau et rejoint le §5. Aucun récit de session ici.
> **Plus aucun fichier d'amorce** (15/11/2026) : l'ordre et l'état vivent ici ; `docs/plans/` ne porte que les références de module (décisions, mesures).
> **Dernière MàJ** : 23/12/2026 · SHA courant injecté par `/reprise`.

## 0. Reprise immédiate

- 🎯 **Rush** : **29 blocs / 522 séq.** (local + bêta) ; reste : `RUSH-DEVELOPPEMENT-SUITE.md` « ⚡ Restes — fiche unique ».
- 📌 **Données jeu** : Lot 0 + ITEMS ; bêta #34720 OK ; Lots 1a/1b + Lot 2 + changelog + Lot 2 bis (audit + réconciliation A/B/C bêta) livrés ; reste passe D manuelle, fiches, 6 onglets, éjection → `PLAN-DONNEES-JEU-CLIENT.md` (rang 70).
- 🧭 **Guides autonomes / DofusPlanet** : cadrés, aucun code produit → `PLAN-GUIDES-AUTONOMES.md` (rang 71) ; DofusDex v2 → `PLAN-REFONTE-OBJECTIF-DOFUS.md` §6 bis.
- 📊 **Stats membre / présences-no-show / vocal / entraide / essai** : cadrés, aucun code → `PLAN-STATS-MEMBRE.md` (rang 72).
- ⚡ **Perf web / audit 360°** : P0→B-3, #1485-#1487, #1630/#1631 livrés ; P2/P3 : `PERF-WEB.md` ; vagues 2+ : rang **4i**.
- 🛠️ **Prod** : `main` = release 13/11 (`508d04d3`), **standby**. Ops, migrations, crons et fenêtre VPS en attente : `docs/MAINTENANCE.md`.
- **Décisions ouvertes (§4)** : `D1`, `D2`, `D4`, `D5`, `D6`, `D8`, `D-R1`, `D-M1`, `D-P1`, `D-H1`, `D-SIM1`, `D-GUIDES1`, `D-STATS1`, `D-ENTRAIDE1`, `D-ANNUAIRE1`, `D-GOUACHE1`, `D-CV2` ; `D7` tranché (landing React, vitrine et landing en Gouache).
- **Dépend de toi** : captures G7/G9/O15 · `sync-assets beta` (tuiles 3.8 + `hd_maps`) · contrôle visuel bêta · décisions des nouveaux plans.

## 1. P0 — Bloquants prod / ops / sécurité (ordre strict)

| Rang | ID | Chantier | État mesuré | Prochain lot | Plan | Bloqué par |
|---|---|---|---|---|---|---|
| 3 | `ouverture-prod` (#57) | Bascule prod | D7 tranché (landing React) ; reste `/llms.txt`, `noindex` Caddy/maintenance, bloc Caddy `sigilos.fr` sans proxy app (`/game-data/*`, `/socket.io/*`) | réécrire le bloc `sigilos.fr` depuis le bloc bêta + checklist Jour J | `docs/ops/GUIDE-DEPLOIEMENT-PROD-JOUR-J.md` · `docs/plans/SEO_REPRISE.md` | — |
| 4h | `durcissements-21-11` | CSP prod, base dev, guards, secrets Caddy | #1485-#1487 mergés ; vérifier restauration icônes `achievements` + smoke test bêta | smoke test | `PERF-WEB.md` §2 · `docs/agents/deploy-vps.md` | — |
| 4i | `audit360-p1` | Surface actions/config, route God/CSP, IPv6, logs, prod/bêta, CI/CD | **vague 1 livrée** (#1630/#1631) — rapport `docs/audits/` | vagues 2+ : logs/PII, CI/gouvernance, INF-01, plans B/C/D | `docs/SECURITY.md` | — |
| 5 | `migrations-ops · ops-vps` | Migrations/bot/crons + VPS sain | 2 migrations additives (20270112/20270113) + VPS à 37 % ; **reste** : apt upgrade + reboot (~29 paquets, prod+bêta ~1–2 min), `ss -tulpn`, test restauration, 99 alertes God, warning 404 guide Rush, bruit `MaxListeners` | jouer migrations bêta/prod, redéployer bot, crons, fenêtre VPS | `docs/MAINTENANCE.md` | — |
| 6 | `caddy-post-503` | POST de maintenance reçoit du HTML au lieu d'un `503 text/plain` | code en place dans `Caddyfile` | vérifier le déploiement VPS / smoke test | `docs/MAINTENANCE.md` | — |
| 8 | `presentation-access` | `presentation:view` absent du rôle Membre ; `/presentation` rend encore le règlement | 1 occurrence dans `src/` | ouvrir la permission + trancher la page | — | **D-P1** |
### 1bis. Reste de l'audit sécurité (13/11/2026)

- **Audit 13/11** : soldé (CSP bêta, jeton legacy coupé 13/12, intent OFF, cAdvisor absent, migrations notifications 15/11). **Branche legacy retirée le 16/12/2026** : `src/lib/storage-utils.ts` ne garde que `<expiry>.<hmac>`, `STORAGE_LEGACY_TOKENS_UNTIL` supprimé, `tests/unit/storage-token-legacy.test.ts` verrouille « ancien format refusé ».
## 2. P1 — Chantiers produit (ordre proposé)

| Rang | ID | Chantier | État mesuré | Prochain lot | Plan | Bloqué par |
|---|---|---|---|---|---|---|
| 9 | `rush-refonte` (T) | Rush : ergonomie, perf | T-1→T-4, G8/O15/G9, O10/O12/G2/T1/T5 ; alignement + multi 2–8 #1661 ; membre unifié #1668 | fiche unique : T-6, graphe succès, raccourcis overlay, V-C, captures G7/G9, sync-assets, phases 4/5, restes multi, Rush Live 24/12 | `docs/plans/RUSH-DEVELOPPEMENT-SUITE.md` | G7/G9 |
| 9c | `classes-dofusdb` | Bellaphone + veille classes | PR #1563 : source unique, grimoire 44 sorts, `class-watch` | crons beta/prod ; `class-watch --apply` ; `CLASS_SPELLS` ; quête Bellaphone | `docs/MAINTENANCE.md` | — |
| 10 | `rush-donnees` (V) | Rush : ressources, ids/icônes, alignement, ocre, Metamob | V-A/V-B/V-G/V-F partiel/V-H ; positions/zaap DPLN ; #1531, #1603, #1636/#1638/#1640 (bêta faite) | fiche unique ; 98 conseils Brâkmarien (mainteneur) ; prod apply | `docs/plans/RUSH-DEVELOPPEMENT-SUITE.md` | V-C : ops |
| 10b | `rush-guide` | Rush : prérequis, succès, ordre, overlay | #1431-#1473 ; guide 29 blocs / 522 séq. (local + bêta) ; T-2c clos ; 3 succès 3/3 ; #1525-#1529, #1531/#1533-#1537, #1539, #1544-#1564, #1603, #1606, #1611 | fiche unique ; contrôle visuel bêta + prod standby ; restes multi | `docs/plans/RUSH-DEVELOPPEMENT-SUITE.md` | — |
| 11 | `tickets-v2` (C) | Module Tickets v2 | refonte v2 ; audit #1650 ; stand-by #1651 ; migration bêta | reste plan : emoji ⏸️, rétention par guilde sans exécutant, §4.2-4.8 (APPROVAL/THREAD_PRIVATE, formulaires, équipe, permissions, SLA/quota, archives, finitions) | `docs/plans/PLAN-REFONTE-TICKETS-V2.md` | — |
| 12 | `roles-multi` (Y+) | Moteur unique de rôles : ancienneté (projection) + vocal + contribution | cadré le 18/10, **aucun code** | R-1 (évaluateur + stockage) → R-2 (cron + annonces) → R-3 (onglet) | `docs/plans/PLAN-MOTEUR-ROLES-MULTI-SOURCES.md` | **D-R1** |
| 13 | `commandes-slash` (Z) | Commandes slash personnalisées (catalogue ∪ guilde, payloads dérivés) | **Z-1/Z-2 livrés le 24/10** (sync réelle rôles + salons, payloads dérivés du catalogue, scope God par guilde) · **25/10 : `/valider-recrue` fix pérenne anti-timeout** (résolution 0 ms à l'ouverture, deferred reply type 5 à la soumission) ; reste Z-3/Z-4 | Z-3 → Z-4 | `docs/plans/PLAN-COMMANDES-SLASH.md` | — |
| 14 | `roles-succes` (S) | Rôles par points de succès ladder (même moteur que Y) | migrations **accordées** le 15/10 | S-1 → S-3 | `docs/plans/PLAN-ROLES-SUCCES.md` | — |
| 15 | `activite-guilde` (N) | Activité de guilde enrichie + notifications | N-1 et N-4 livrés pour les paliers ; **4 sources restantes** (Dofus, succès, donjons/DJ, songes) | N-2 (4 sources) → N-3 → N-4 | `docs/plans/PLAN-ACTIVITE-GUILDE.md` | — |
| 16 | `raid` (G) | RAID : calendrier, clôture/no-show, strat, overlay, données | §1/§3/§24/§25 livrés ; **R1-P0 livré** (PR #1170) ; **R1 (no-show) ouvert** | R1 → R2 → … → R10 | `docs/plans/PLAN-RAID.md` | **D1 + D2** |
| 17 | `orphelins` (F) | Reprise de relai quand le créateur d'un raid/DJ/quête a disparu | né le 01/10 | F-A → F-B → F-C | — (à créer) | **D3** |
| 18 | `marche` (I) | Marché : images d'embeds, validation FR, lot multiple (5 objets), multi-embed | S7 livré ; reste le lot multiple et l'étape « Publication » | I-1 + lot multiple | — (à créer) | **D-M1** |
| 19 | `services` (J) | Services : clôture, inactivité, feedback, images, forum ; `valider-recrue` en ticket | ouvert · **25/10 — un salon par flux** (PR #1113 + branche empilée) : annonces en **forum obligatoire** (tags par catégorie), demandes en forum **ou** texte ; **anti-doublon** (édition = PATCH, jamais un 2ᵉ sujet) ; statut de publication remonté à l'écran (badge + bouton Publier) · **bouton Documentation `services` ajouté** (contenu écrit en local, à uploader) | J-1 → J-2 | — (à créer) | — |
| 20 | `succes` (K) | Succès & encyclopédie : onglet Monstres, succès imbriqués | ouvert | K-1 → K-2 | — (à créer) | — |
| 21 | `mini-jeux` (H) | Mini-jeux & salons temps réel : solidité Redis, solo, Panthéon, HUD/UX | ouvert | H-1 → H-2 | — (à créer) | — |
| 22 | `deslop` (L) | Déslop global : dashboard, admin, modales, ressources, missions, ladder, worldmap | ouvert · aligner les nouveautés · landing Gouache livrée 20/12 (rang 69) | L-1 → L-4 | — (à créer) | — |
| 23 | `guildes-admin` (M) | Guildes & admin : calendrier, profil, stuff, édition staff, logs | volet `membres` livré (05/10) · **inventaire des mules** et **pseudo vérifié au ladder + embed « fin d'essai »** livrés le 25/10 | M-1 reste (calendrier/profil/stuff) → M-2 → M-3 | `docs/plans/PLAN-DESLOP-ANNUAIRE.md` | — |
| 24 | `god-refonte` (O) | Refonte God « Guildes & Users » ; tickets d'exploitation : signalements fusionnés le 14/11, **G4 livré le 15/11** (panneau dédié, catégories libres, runtime, CSAT) | plan vivant ; **tickets clos** | G1 → G12 | `docs/plans/PLAN-REFONTE-GOD-GUILDES.md` | — |
| 25 | `acquisition` (E) | SEO / contenu : autorité avant volume | 23/12 : assainissement (robots, hub, -2, almanax, skill) | E-1 → E-2 → E-3 ; backfill `MonsterStat` | `docs/plans/SEO_REPRISE.md` | **D6** |
| 27 | `salons-vocaux` (Q) | Module « salons vocaux temporaires » (cahier V2.1) | idée neuve, **à cadrer** | cadrage → lots | `docs/plans/PLAN-SALONS-VOCAUX.md` | **D4** |
| 28 | `onboarding` (ONB) | Onboarding & acquisition (prospect → guilde) | proposition du 06/09 | valider la proposition + migration | `docs/plans/PLAN-REFONTE-ONBOARDING.md` | **D5** |
| 29 | `reseau` (NET) | Durcissement réseau : Cloudflare/WAF devant `sigilos.fr` ? | à décider | décision + DPA + pages RGPD | — | **D8** |
| 30 | `observabilite` (W) | Sentry : couverture bot/workers, 25 crons, alertes | W-1/W-2 livrés le 11/10 | W-3 → W-6 | `docs/agents/journal-sessions-2026.md` (bloc 11/10) | — |
| 31 | `dofusdb-zero` (U) | Zéro dépendance DofusDB à l'exécution | cadré 08/10 ; Lot 0 providers + Ressources locales + journal panoplies #1657 ; **DofusDude encore présent** (conditions, Services, recherche) | suite = rang 70 (`PLAN-DONNEES-JEU-CLIENT.md`) | `docs/plans/PLAN-DONNEES-JEU-CLIENT.md` | — |
| 32 | `solveurs` | Solveurs tactiques (Kalisthe, Minogolem, Harebourg) : données de combat, pas de décompilation | prototypes dans `src/temp/` | cadrer → POC | `docs/plans/PLAN-SOLVEURS-TACTIQUES.md` | — |
| 62 | `da-wakfu` | DA « Gouache Wakfu » : Rush puis dashboard | E0→E3e, panneau public, hero plafonné ; reste E4 dashboard (rang 66), cycle de vie (73), Bonus (74) | E4 + annexes via plans dédiés | skill `sigilos-da-wakfu` | — |
| 63 | `profil-refonte` | Profil dashboard : déslop, un accent, 8 onglets | P1→P4 + P3-bis livrés | P2-ter : 5 fichiers (palette 30, slop 65) | `docs/plans/PLAN-REFONTE-PROFIL-DASHBOARD.md` | — |
| 64 | `rush-contraintes` | Conditions de quête en infos (jamais blocage) | V3 + #1531 : 391 séq. locales / bêta 392 (161 multi-combats, 719 combats) | prod standby ; 4 donjons Maïmane 0 à ajouter | `docs/plans/RUSH-DEVELOPPEMENT-SUITE.md` §H | — |
| 66 | `perf-web` | Performance web + dashboard | P0 #1476, P1-1 #1479, P1-2 #1482, B-1/B-2 #1483/#1484, B-3, DASH-SOCLE/BENTO | P2/P3 cadrés (`PERF-WEB.md` §6) : P2 à exécuter, P3 CDN **D8** ; **dashboard Lot 3 Gouache** + contrôles/p95 | `docs/plans/PERF-WEB.md` | — |
| 61 | `souverainete-images` (SO) | Souveraineté 100 % des visuels | S1 + S1b + S2 livrés ; 2 294 apparences (`remaining: 0`) ; hybride `ASSETS_REMOTE_FETCH` désactivé | S3 (couverture) → S4 (cron + alerte) | `docs/plans/PLAN-SOUVERAINETE-IMAGES.md` | — |
| 68 | `harnais-restes` | Harnais après #1601 | QW4 protocole de dérive/reprise (OpenCode V2) ; M1 confinement/modèle de menace ; kit portable multi-projets | QW4 → décision M1 → kit portable | `docs/agents/harnais.md` | — |
| 69 | `landing-gouache` | Landing + pages publiques Gouache | L1-2/C landing V2, overlays, Communauté (#1648/#1645/#1649) | lots A `/boss`, B `/bestiaire`, D `/guilds`, E finitions + illustrations | `docs/plans/PLAN-PUBLIC-V2.md` | — |
| 70 | `donnees-jeu-client` | Pipeline client Dofus, fiches encyclopédie, 6 onglets Ressources, éjection | Lot 0 + ITEMS ; Lots 1a/1b extraction privée (31 datasets, snapshots 3.8.4.9/3.8.8.17) ; Lot 2 ingestion #1704 + changelog #1707/#1710 ; Lot 2 bis audit #1711/#1713 + réconciliation bêta #1716/#1717/#1719 (A/B/C auto sur stable sans anomalie ; panoplies/effets/quêtes à 0 écart) | Passe D manuelle (orphelins + 1 donjon) ; Lot 3 fiches ; Lot 4 Gouache ; Lot 5 éjection ; placements §5 | `docs/plans/PLAN-DONNEES-JEU-CLIENT.md` | — |
| 71 | `guides-autonomes` | Guides autonomes DofusPlanet + DofusDex v2 | cadrés 20/12, aucun code produit ; dump dans `src/temp/dofusplanet` non versionné | trancher D6/progression/moteur ; normaliser dataset ; POC Bonta/Brâkmar ; zones/dimensions ; DofusDex v2 §6 bis ; public A/B/D/E, réfugiés avant févr. 2027 | `docs/plans/PLAN-GUIDES-AUTONOMES.md` · `PLAN-REFONTE-OBJECTIF-DOFUS.md` §6 bis | **D6**, **D-GUIDES1** |
| 72 | `stats-membre` | Stats membre, présences/no-show, vocal/co-présence, entraide, essai | cadré 20/12, aucun code ; `HelpCredit` dormant ; bot vocal incomplet | Lot 1 agrégateur + onglets Statistiques/Bilan ; Lot 2 no-show ; Lot 3 collecte + bot ; Lot 4 co-présence ; entraide E1→E3 reconnaissance seule ; essai à cadrer | `docs/plans/PLAN-STATS-MEMBRE.md` | **D-STATS1**, **D-ENTRAIDE1** |
| 73 | `guildes-ux` | Cycle de vie : lots 3 (simplification UX Staff/Pilotage/Onboarding/God) et 4 (Gouache) | Lots 1/2/2 bis #1659/#1663/#1667 livrés ; reste nettoyage orphelins à lancer, lots 3/4 ; plan à jour | lancer God Stockage orphelins ; un onboarding/menu admin, D5, écrans honnêtes, God Guildes ; Gouache + contrôles ; D-C/D-D/D-E, 4.1-4.3 | `docs/plans/PLAN-GUILDES-CYCLE-DE-VIE.md` | **D5**, **D-CV2** |
| 74 | `bonus-ui` | Module Bonus + sélecteur de rôles DA Gouache | demande 20/12 ; sélecteur de rôles sans recherche, styles hors DA | sélecteur partagé avec recherche + refonte du module Bonus | `docs/plans/PLAN-REFONTE-BONUS.md` | — |
| 76 | `defis-pvm` | Défis PvM | Lot 1 livré 23/12 | Lots 2-5 | `PLAN-DEFIS-PVM.md` | — |


## 2 bis. God — rétention, télémétrie, vue d'ensemble (cadré le 16/11/2026 — lots A, B et C livrés)

| Rang | ID | Chantier | État mesuré | Prochain lot | Plan |
|---|---|---|---|---|---|
| A | `retention-logs` | Purge `TelemetryEvent` **90 j** + `ServiceActivityLog` **365 j**, branchée sur `cleanup-logs` **et** le janitor ; compteurs dans God « Stockage » | **livré le 16/11/2026** : policy + core, wiring `cleanup-logs`/janitor, compteurs God « Stockage » (35 tests ciblés) | — (mesure des compteurs avant/après la 1ʳᵉ passe) | `docs/MAINTENANCE.md` |
| B | `god-telemetrie` | `?tab=telemetry` : filtre guilde (CUID vs snowflake), chemins complets, détails admin, filtres serveur, pagination, déslop | **livré le 16/11/2026** : portée CUID/snowflake résolue côté serveur, flux serveur filtré + paginé, chemin complet copiable, langue, **0 motif** de slop (46 mesurés) | — | — |
| C | `god-overview` | `?tab=overview` : retirer « Indicateurs plateforme » + « Activité de la plateforme », refonte bandeau / Worker / Broadcast / santé | **livré le 16/11/2026** : sections KPI/activité retirées, SSE supprimé, bandeau compact, cartes tokenisées, santé sans polling caché (−1 161 lignes) | — | — |

## 2 ter. God — guildes, annuaire visiteurs et reprise (cadré le 16/11/2026)

| Rang | ID | Chantier | État mesuré | Prochain lot | Plan |
|---|---|---|---|---|---|
| D1 | `discord-stellium` | Bouton « Discord SigilOS » en interne guilde (sidebar + page Tickets) | **livré le 16/11/2026** : mesure API Discord (`uX7G6SUDgN` → guilde SigilOS ; `/discord` → STELLIUM, nom interne), 2 liens via `NEXT_PUBLIC_DISCORD_INVITE_URL` (`src/lib/discord-invite.ts`), rangée sidebar en `flex-wrap` (232 px), cible 44 px sur Tickets, verrou 3 tests | — | amorce locale `src/temp/amorce-reprise-2026-11-16-god-chantiers.md` (non versionnée) |
| D2 | `ladder-libelles` | `#364` / `#13` : rangs explicites | **livré le 16/11/2026** : « Rang succès » (Ankama) / « Rang interne » (SigilOS), ordinal déterministe U+202F (`364ᵉ`, `1ᵉʳ`, `—`), info-bulles, carte en `flex-wrap` (390 px), verrou 3 tests | — | idem |
| D3 | `visiteurs-filtre-serveur` | `/visiteurs` : serveur du lecteur par défaut + dropdown pour explorer (option 2) ; consentement global | **livré le 16/11/2026** : `serverId` borné 1..9999 + `all`, défaut lecteur, consentement `showOnDirectory` global (liste **et** fiche), menu serveur `ALL_DOFUS_SERVER_ENTRIES`, colonne Serveur (sous le pseudo en mobile), i18n FR/EN, plan D-V18 révisé, 81 ciblés | — | idem |
| D4 | `god-lot4` | Lot 4 « Le God voit tout » (G7/A4/A5) | **livré le 25/09/2026** (#752) : `createAuditLog` route les actions God vers le journal plateforme (`isGodActorWithoutGuildAuthority`), fiche guilde lue par `isSuperAdmin`, « erreur de chargement » ≠ « accès refusé » ; verrou `god-sees-everything` (9 tests) | — | `docs/plans/PLAN-REFONTE-GOD-GUILDES.md` |
| D5 | `god-lot5` | Lot 5 : langage, tour de contrôle, roster, RBAC, users (G1/G2/G3/G5/G9) | **livré le 17/11/2026** : **G1** glossaire unique (`src/lib/god-status-glossary.ts`), légende, infobulles, libellés humains ; **G2** action « Autoriser une guilde », sections vides masquées, compteurs accessibles ; G3/G5 couverts par la fiche guilde ; **G9** = `?tab=tickets`, aucune route `/god/users` ; verrous `god-status-glossary` (7) + `god-tour-controle` (4) | — (soldé) | `docs/plans/PLAN-REFONTE-GOD-GUILDES.md` |
| D6 | `god-lot6` | Lot 6 : déslop God, tokens, plafond `god-deslop.test.ts` | **livré le 17/11/2026** : **zéro** palette en dur (`zinc/emerald/amber/rose/white/black…`), **zéro** forme hors DA (`font-black`, `rounded-2xl/3xl`, `backdrop-blur`, `tracking-widest`, `shadow-lg/xl/2xl`, rayon > 12 px) sur les 78 fichiers God ; `user-list.tsx` orphelin + `forceDeleteUser` supprimés ; garde réécrite (palette, formes, kit) et plafond **79 → 78** ; 39 fichiers tokenisés | — (soldé) | `docs/plans/PLAN-REFONTE-GOD-GUILDES.md` |
| D7 | `owner-id-uuid` | Normaliser `GuildConfig.ownerId` vers l'identifiant interne `User.id` (CUID) | **livré le 17/11/2026** : mesure locale 7 guildes → 3 snowflakes (3/3 résolubles), 3 nulles, 1 interne ; `resolveGuildOwnerWriteId` branche l'onboarding, les deux self-heals (dashboard et RGPD) écrivent l'identifiant interne, le transfert reste interne ; script `scripts/backfill-guild-owner-id.ts` (dry-run par défaut, compteurs seuls) ; verrou `guild-owner-normalization` (13 tests). **Bêta faite le 17/11/2026** : 3/3 normalisées, contrôle idempotent à 0 | **reste prod** : déployer, puis dry-run + `--execute` | `docs/MAINTENANCE.md` § Backfill ownerId |
| D8 | `ops-retention` | Première passe de rétention (lot A) | **bêta faite le 17/11/2026** : 15 296 événements `TelemetryEvent` > 90 j purgés en 4 passes (5 000 + 5 000 + 5 000 + 296), 11 journaux d'audit > 30 j et 2 sessions God > 90 j ; `ServiceActivityLog` 0 ; contrôle final à 0 ; **reste prod** | dry-run → exécution → compteurs (prod) | `docs/MAINTENANCE.md` |
| D9 | `ops-visuel` | Contrôle visuel 390/768/1024/1440 de `?tab=telemetry` et `?tab=overview` | non fait (humain) | captures + validation | `docs/ROADMAP.md` §2 bis |

**Ordre** : **D1 → D7 livrés** (D1–D3 le 16/11/2026, D4 le 25/09/2026, D5–D7 le 17/11/2026) ; reste **D8/D9**, vérifications humaines à faire dès que possible.

**Visiteurs** : **V4 → V9 livrés côté code** ; les migrations V4 (`PublicBountyCompletion`, `UserBountyCompletion`, `characterSlot`) bêta à jour ; prod à vérifier.

## 2 quater. Visiteurs — avis, personnages et personnalisation (V4→V9, livrés les 16-17/11/2026)

| Rang | ID | Chantier | État mesuré | Prochain lot | Plan |
|---|---|---|---|---|---|
| V4 | `avis-recherche` | Avis de recherche cochables (visiteur + interne), **par personnage**, et filtres communs « fait / cherchent encore » | **livré le 16/11/2026** : deux migrations **additives** (`PublicBountyCompletion`, `UserBountyCompletion`, `characterSlot` sur les coches), `togglePublicBounty` / `toggleUserBounty`, fiche interne `BountyFicheView` partagée, section Avis dans `/visiteurs?vue=succes`, carte « Avis de recherche » dans Mes Succès | — | `docs/plans/PLAN-ESPACE-VISITEUR.md` |
| V5 | `visiteur-page-perso` | Page perso et fiche lecture seule personnalisées | **livré le 16/11/2026** : hero classe/serveur/guilde, compteurs réels (succès et avis distincts, tous personnages), visibilité, raccourcis ; **V5 bis** fiche `/visiteurs/[id]` : listes de succès et d'avis plafonnées, mules, activités, Rush si `showRushProgress`, Metamob vérifié ; clé et `userId` jamais exposés | — | idem |
| V6 | `visiteur-filtres-hover` | Survol et sélection des filtres `/visiteurs` | **livré le 16/11/2026** : `hover:bg-surface` invisible sur `.reg-panel` corrigé en `elevated/60`, ring actif, focus visible | — | idem |
| V7 | `ocre-parite-visiteur` | Carte « Quête de l'Éternelle Moisson » du visiteur alignée sur l'interne (possession et synchro) | **livré le 16/11/2026** : `owned` normalisé (`normalizeQuestMonster`), comptage commun (`isOcreMonsterNeeded`), `OCRE_TOTAL_STEPS = 34`, « Forcer la synchro » avec `skipCache`/`revalidate: 0`, relecture du patch sans cache + `revalidateTag` par pseudo ; verrou `ocre-possession-parity` | — | `docs/plans/PLAN-ESPACE-VISITEUR.md` |
| V8 | `visiteur-fiche-filtres` | Filtres des listes visiteur (succès, avis, métiers) | **livré 16/11/2026** : `visitor-profile-filters` (recherche accent-insensible, personnage, donjon/zone, niveau min), `VisitorProfileLists` paginé par 24, plafonds 200/120, i18n FR/EN ; verrou `visiteur-profile-filters`. **Complété 17/11/2026 (#1417)** : tableaux denses, tri donjon/zone/nom/points/niveau, combobox donjon/zone, **filtre donjon obligatoire** (« N donjons » + consigne), image du donjon, icônes de synthèse, favicon Metamob + % Ocre | — | `docs/plans/PLAN-ESPACE-VISITEUR.md` |
| V9 | `succes-communs-filtre` | Hub `/visiteurs?vue=succes` : avis et donjons dans **une seule** zone maître-détail | **livré le 17/11/2026** (#1417) : filtre d'URL `?liste=avis` (avis prioritaire sur un ancien lien mixte), plus d'avis empilés sous les donjons, recherche `q` partagée, verrou `visitors-hub` | — | `docs/plans/PLAN-ESPACE-VISITEUR.md` |

## 2 quinquies. Fiches publiques — retours du 16/11/2026

| Rang | ID | Chantier | État mesuré | Prochain lot | Plan |
|---|---|---|---|---|---|
| B1 | `boss-fiche-simu-responsive` | Fiche boss : simulation vide + responsive des fiches avis/boss | **livré le 16/11/2026** : `knownSpellIdsForMerge` (garde vide ⇒ sorts Dofensive conservés), vues Succès empilées avant `2xl`, verrou `boss-simulation-spells`. **Complété le 17/11/2026 (#1415)** : `SpellRangeGrid` à seuil **conteneur** (`@container` + `@5xl` = 64 rem) au lieu de la fenêtre (`2xl`), prop `embedded` (plus de seconde carte sur la fiche avis/monstre) | — | `docs/CONTEXT.md` |

## 2 sexies. Objectif Dofus — refonte : `PLAN-REFONTE-OBJECTIF-DOFUS.md` ; H1 #1580, L1 #1583, DofusDex 3.8 #1584, accès RO/ops #1586–#1588, L0/L3 #1590, L4 #1591, L2 #1592, PiP #1593, L5 #1594, L6 #1595, God #1596, retours UI/Ganymède #1597, Mapmonde La Source 3.8 + zones + SigilGuesser #1598, **Titan Zuhul + fiche carte + mode Aventure 3.8** #1600, **L7 suppression complète Ganymède** #1602, **God Zones (DofusDB/client + événements)** #1607 faits ; reste sync-assets bêta, finitions/audit, **DofusDex v2** (plan) et **guides autonomes/DofusPlanet** (`PLAN-GUIDES-AUTONOMES.md`, rang 71).

## 3. P2 — Dette, hygiène, documentation (ordre souple)

| Rang | ID | Chantier | État mesuré | Prochain lot | Plan |
|---|---|---|---|---|---|
| 34 | `menage` (B-2/B-3 → F) | 74 fichiers morts, 16 scripts, doublons, `seed.ts` IDs réels, `refs/cline` 307 + 2 stashes | lot A (7 deps) et B-1 (24 fichiers) livrés le 19/10 | B-2/B-3 → C → D → E → F | — |
| 35 | `hygiene-logs` (F5/F6) | **191** occurrences `console.*` dans `src/` + `services/` (57 fichiers) ; logger ne masque pas `discordId`/`email` | mesuré le 17/12/2026 (audit 360°) | remplacer par `logger`, masquer snowflakes/e-mails | `docs/RULES.md` |
| 36 | `docs-arbo` | `AUDIT-ARBO-2026-09.md` + `ARCHIVES-TEMP-2026-09.md` : historique pur | 30 Ko | conserver ou supprimer après extraction | `docs/arbo/` |
| 37 | `references` | 3 références possiblement orphelines : `FACTS_GUILDE_2026.md`, `OCR_STRATEGY_2026.md`, `REDIS-OCR-SETUP.md` | 1 à 2 citations chacune | vérifier puis fusionner/supprimer | `docs/reference/` |
| 38 | ~~`service-activity-log`~~ | **Résolu le 16/11/2026 par le lot A** (`retention-logs`) : purge à **365 j**, par guilde, branchée sur `cleanup-logs` et le janitor | ≈ 232 ko, hors top 30 | — | `docs/MAINTENANCE.md` |
| 39 | `harebourg-solver` | `harebourg-solver.ts` : brancher ou retirer ? | 1 occurrence | trancher | — |
| 40 | `admin-members-doc` | Doc vivante `admin-members` à mettre à jour | `docs-catalog.ts` figé | éditer dans `/god/docs` | — |
| 41 | `captures-a3` | 3 captures 1440 / 1024 / 390 manquantes | session navigateur connectée | les prendre | — |
| 42 | `active-context-rotation` | Purge effective des blocs ou abandon de la règle des 6 ? | 6 blocs | trancher | `docs/agents/activeContext.md` |
| 43 | ~~`harness-maintenance`~~ | **Résolu le 23/11/2026** : harnais H0-H7, adaptateur OpenCode, source unique `.agents/skills`, règles dans `docs/agents/rules`, garde-fous `opencode.json` testés, sortie de Cline | — | — | `docs/agents/harnais.md` §12-14 |
| 44 | ~~`god-system-polish`~~ | **Résolu le 13/11/2026** : cAdvisor supprimé (SEC-04), carte « Conteneurs » retirée ; les autres métriques God restent | — | — | — | — |
| 45 | `grafana-alerts-audit` | Règles d'alerte Grafana éventuelles dans `grafana_data` : plus exécutées | volume conservé, non audité | lister et recréer dans Sentry/webhook si nécessaire | `docs/MAINTENANCE.md` |
| 46 | ~~`deploy-sha-normalize`~~ | `deploy-cd.sh` refuse un SHA 8/40 alors que la CI publie 7 caractères | ✅ **résolu (vérifié 17/12/2026)** : `require_sha7()` refuse tout SHA ≠ 7 caractères | — (rien) | `docs/agents/deploy-vps.md` |
| 47 | ~~`telemetrie-retention`~~ | **Résolu le 16/11/2026 par le lot A** (`retention-logs`) : purge à **90 j**, par lot, branchée sur `cleanup-logs` et le janitor | mesuré sur le VPS le 20/10/2026 : **24 Mo**, 2ᵉ plus grosse table applicative | — | `docs/MAINTENANCE.md` |
| 48 | `crits-incoherents` | Effets **critiques inférieurs** aux dégâts de base publiés sur les fiches boss (ex. Phossile : base 426-480, crit 71-80) | mesuré le 20/10/2026 sur **Comte Harebourg** : base 639-810, crit **71-90** (même symptôme) ; `isCoherentCritJet` existe (lot R-4) mais le chemin Dofensive formate les crits en **chaînes** (`criticalEffects?: string[]`) **avant** le contrôle → la règle ne s'applique pas | garder `{min,max}` jusqu'après le contrôle, puis formater ; test de non-régression sur un sort réel | — (à créer) |
| 49 | `donjons-sans-donnees` | **25** donjons de la base sans entrée au catalogue local ⇒ fiche « partielle » (ni résistances, ni butin) | mesuré le 20/10/2026 : **34/151** bandeaux, **9 corrigés par alias** (#1051) ; fichier déployé **identique au dépôt** (187 entrées) ⇒ pas un fichier périmé | vérifier la couverture de `siphon-dungeon-monsters.mjs`, relancer le siphon, puis `sync-assets.sh` (bind mount) | — (à créer) |
| 50 | `simulation-refonte` | Simulation tactique (fiche boss + overlay) : doc développeur, état dans l'URL, page outil | S-1 mesuré | S-2 (doc repliable) → S-3 (`/simulateur`), après **D-SIM1** | — | — |
| 51 | `boss-fiche-locale` | Les commandes Discord `/boss` et `/monstre` interrogent encore **DofusDB de façon synchrone** alors que `getLocalMonsterFiche` existe (siphon + bestiaire local, zéro réseau) | mesuré le 20/10/2026 : la route contient encore `getMonsterStats` (×2) et `mob.grades?.[mob.grades.length - 1]` ; le test « réponse < 3 s » (écrit le 16/10, conservé hors dépôt puis consigné ici) **échouerait** tant que la bascule n'est pas faite | basculer les 2 commandes sur `getLocalMonsterFiche`, garder un repli explicite (« fiche indisponible »), activer le test | — (à créer) |
| 52 | `galerie-variantes` | **Galerie Stuff** : variantes proposées par le joueur, sans toucher au stuff Dofusbook | **livré le 26/10/2026** (`resolveVariantPreview`, tag VARIANTE) | — (rien) | — | — |
| 53 | `passifs-objets` | **Effets passifs officiels** des objets | **livré** 23/10/2026 — **117 sorts** dans `src/data/item-passives.json`, repli inventé supprimé | 38 sorts sans description : à rejouer via le siphon | — | — |
| 54 | `supply-chain` | Débloquer la porte de sécurité (`zod` 4.6.7, `undici` 7.30.1) | **livré** 23/10/2026 (PR #1101) : migration zod 3 → 4 sur 26 fichiers, `security:audit` franchie | — (rien) | — | — |
| 55 | `rush-restes` | **Absorbé le 22/11** dans la fiche unique | mesuré | voir fiche unique §H | `docs/plans/RUSH-DEVELOPPEMENT-SUITE.md` | — |
| 56 | `live-discord` | Annonces de créateurs : live Twitch + nouvelle vidéo YouTube, **deux salons distincts** (Twitch / YouTube) + **deux interrupteurs** + ping par guilde, une annonce par session/vidéo (cron 5 min) | **livré** le 02/11/2026 · **scindé** le 04/11/2026 (salons et interrupteurs distincts, migration additive avec reprise du salon existant) | — (rien) | `docs/MAINTENANCE.md` | — |
| 59 | `god-rush-ux` | **Éditeur God Rush** : studio 3 panneaux (arbre / liste / inspecteur), Ctrl+K, filtres, actions de masse, DA God | **E1, E2b, E2c, E2d, E3c, E4 livrés** · coque 10/11 · Combat + liens 13/11 · dette DA 577 → **0** | **E5 livré** · choix Brak (#1539) · sous-blocs (#1547) · pied sticky (#1545) · panneau Dofus (#1554/#1555) | `docs/plans/REFONTE-EDITEUR-RUSH.md` | — |
| 75 | `seniority-roles-plafond` | Rôles d'ancienneté > 5 000 membres Discord | audit 21/12 : troncature à 5 000 relue depuis `after=0` (« passe suivante » faux) ; annonces chargées sans filtre de palier | consigner ou paginer par curseur | — | — |
| 60 | `standby-etendu` | Marché (`market-expire`), demandes de service (`cleanup-inactive-service-requests`) et sondages (`close-old-polls`) : **aucune pause** — ni bouton, ni colonne, l'expiration est subie | mesuré le 05/11/2026 (3 modèles avec `standBy` : `DjSearchPost`, `DreamRun`, `GuildEvent` ; les 3 autres n'en ont pas) | si demandé : colonne `standBy` sur 3 modèles (**migration**) + bouton + gardes de cron | `docs/MAINTENANCE.md` § Stand-by | — |
## 3 bis. File d'exécution — Rush Sylvestre + espace visiteur

> **Seul ordre pour ces deux périmètres.** Le **détail des restes** vit dans **une seule** section :
> `docs/plans/RUSH-DEVELOPPEMENT-SUITE.md` « Restes — fiche unique » (22/11/2026). Les rangs
> 9/10/10b/55/59 n'en portent plus le détail. Une amorce de session ne recrée pas de file.

| # | Chantier | Rang | Taille |
|---|---|---|---|
| 1 | ~~Test flaky `lot4-slash-commands-api-keys` (timeout 5 s)~~ ✅ **livré le 12/11** | — | S |
| 2 | ~~Brouillon local du formulaire de quête (E2b-suite 2/2)~~ ✅ **livré le 12/11** | 59 | M |
| 3 | ~~Fiche visiteur — affinage (assets, hiérarchie)~~ ✅ **soldé le 15/11/2026** (validé user, rien à faire) | 57 | — |
| 4 | ~~Dette DA du studio (577 motifs → 0, E4)~~ ✅ **livré le 12/11/2026** — 572 → 0, verrou `rush-editor-ui` | 59 | M |
| 5 | **Restes Rush** — `RUSH-DEVELOPPEMENT-SUITE.md` « Restes — fiche unique » (16/12 : #1525-#1607 + #1611 batch succès ; restent ops bêta/prod, graphe, raccourcis ; ⑯/⑰/⑱ clos ; 98 conseils = rédaction mainteneur hors dev) | 9 · 10 · 10b · 55 · 59 | — |
| 13 | ~~Tour guidé (reste V2a-4)~~ ✅ **livré le 16/11/2026** (profil + guide Rush, connecté/anonyme) · V3 (God visiteurs) — **V2d abandonné** · **reste** : contrôle visuel 390/768/1024/1440 (bulle + parcours anonyme/connecté) | 57 | ? |


## 4. Décisions en attente (elles bloquent un rang)

| # | Décision | Bloque |
|---|---|---|
| **D1** | Facteur Kamas Violets de la clôture : `*10` (code) vs `*10 000` (seuil) | rang 16 (RAID R2) |
| **D2** | Stocker `raidPurpleKamasCost` à la clôture (sinon `undo` rembourse `?? 30`) | rang 16 |
| **D3** | ~~Orphelins : fermer ou laisser vivre un raid sans capitaine ?~~ **Tranché le 25/10/2026** : clôture d'office à **+48 h** (après le rappel de +24 h), **traçable** (`closedBySystem`) et **rattrapable** (présents + score possibles ensuite, annulation 24 h) | — (soldé) |
| **D4** | `PLAN-SALONS-VOCAUX` : retenir et cadrer, ou archiver ? | rang 27 |
| **D5** | Onboarding 06/09 : proposition validée ? (migration à appliquer) | rang 28 |
| **D6** | Acquisition : ordre des lots + une page n'entre au sitemap que si elle porte de la donnée réelle | rangs 25, 71 |
| **D-GUIDES1** | Guides autonomes : progression indépendante par guide ou partagée ? moteur Rush réutilisé ou moteur léger dédié ? | rang 71 |
| **D-STATS1** | Stats membre : rétention 180 j paires / 365 j membre ? noms des partenaires visibles par le membre ? ordre de démarrage ? | rang 72 |
| **D-ENTRAIDE1** | Entraide : barème par défaut par catégorie, seuil de confirmation, catégories activées par défaut | rang 72 |
| **D-ANNUAIRE1** | Annuaire `/guilds` : nb de membres actifs sur fiche minimale ? tag Guilde visiteur par défaut ou opt-in ? opt-out admin/migration validé ? | rang 69 |
| **D-GOUACHE1** | Dashboard Lot 3 : habiller le contenu seul ou aussi sidebar/topbar ? | rang 66 |
| **D-CV2** | Cycle de vie : plafond 2 guildes pendant la grâce, restauration libre-service, `purgeHold`, export des données, préavis e-mail | rang 73 |
| **D7** | ~~Landing : `maintenance.html` vs `page.tsx`~~ **Tranché le 16/11/2026** : à l'ouverture, `sigilos.fr` sert la **landing React** (même page que la bêta) ; refonte ultérieure de la landing **sans cadrage** pour l'instant | — (soldé) |
| **D8** | Cloudflare devant `sigilos.fr` : oui (DPA + cookie `__cf_bm`) ou non (Caddy seul) ? | rang 29 |
| **D-R1** | Moteur de rôles : voie A (vocal **total** universel, recommandée) ou voie B (fenêtres + reset bot, 1 migration) ? | rang 12 |
| **D-M1** | Marché lot multiple : valeur d'`enum` (migration additive ?) + une `MarketDiscordMessage` par objet (migration ?) | rang 18 |
| **D-S1** | ~~`ServiceActivityLog` : borner (purge) ou conserver comme preuve de litige ?~~ **Soldé le 16/11/2026** : purge à 365 j par le lot A (`retention-logs`) | — |
| **D-P1** | `/presentation` : redirection vers le hub, ou retrait du bloc + entrée de menu ? | rang 8 |
| **D-H1** | `harebourg-solver.ts` : brancher (quel écran ?) ou retirer ? | rang 39 |
| **D-AC1** | ~~`activeContext.md` : purge effective des blocs, ou abandon de la règle des 6 ?~~ **Tranché le 21/12/2026** : règle des 6 blocs conservée (le 7ᵉ sort via `git log`), journal gelé à 171 blocs | — |
| **D-SIM1** | **Écart de dégâts en simulation** : Intelligence 1991 (jeu) vs 1323 (calcul) — ratio 1,39 = exactement 1242/893. Trancher : (a) fournir le **payload Dofusbook brut** de la fiche concernée, ou (b) autoriser un dump temporaire des stats passées à `computeSpellDamage`. Sans mesure, aucun chiffre ne bouge : la géométrie d'`Attirance` est déjà prouvée par test, mais la référence de poussée (« vers le centre de la zone » vs « vers le lanceur ») reste à confirmer pour Glacier | rendu fidèle de la simulation (rang 50) |
| **D-G1** | ~~Suivi entre membres~~ **Cadré 26/11** : `?tab=guilde` = **L6** du plan Objectif Dofus | — |

## 5. Registre des chantiers clos (une ligne, jamais de détail)

| ID | Chantier | Livré |
|---|---|---|
| `AUDIT-SUPPRESSIONS` | Audit 24/12 : protection propriétaire D7 dans les 2 formats (`matchesGuildOwner`) + UI, suppression ACTIVE réservée au God, révocation JWT (marqueur Redis) et tokens Discord, événements réattribués avant suppression complète, e-mail Discord jamais mappé (`mapDiscordProfileToAuthUser`), `APPLICATION_DEAUTHORIZED` sans archivage ni suppression d'Account, fin d'essai/J-3 filtrés sur présence Discord + fiches registre nettoyées au départ — verrous `guild-owner-match`, `discord-auth-profile`, `session-revocation`, `discord-token-revoke`, `trial-end-departed-member`, `audit-suppressions-gardes`, `discord-account-hygiene` | 24/12/2026 |
| `GUIDES-SEO-RAIDS` | Guides, SEO, Rush, overlays raids, outils PWR/Brisage, énigmes coop (#1683–#1691 SEO 23/12) — verrous `guides-*`, `raid-*`, `*-lot7` | 23/12/2026 |
| `UI-MISSIONS` | Missions — Gouache (2 pages, visuel, 5 modales) — verrou `missions-da-gouache` | 23/12/2026 |
| `UI-CALENDAR` | Calendrier — DA Gouache (en-tête illustré Gouache, grille, cartes, 7 modales) — verrou `calendar-da-gouache` (5) | 21/12/2026 |
| `UI-SERVICES` | Services — DA Gouache (9 modales) — verrou `services-da-gouache` (8) | 21/12/2026 |
| `UI-DJ` | Donjons & Quêtes — DA Gouache : en-tête `gouache`, fiche détail en modale, clôture Radix (Terminer), carte quête HD compacte, filtres refondus, cartes mémoïsées, scope `DA_DASHBOARD_SCOPE` — verrous `dj-da-gouache` (5), `dj-module-complet` (7), `dj-detail-cloture-et-carte` (6) | 21/12/2026 |
| `DASH-SOCLE · DASH-BENTO` | Dashboard — données allégées (stats 47→7, croissance réelle, sondages/focus légers, Almanax borné, sections streamées) · Bento (stats/Aujourd'hui, Agenda+Groupes / Activité, grille adaptative, flux libellé/regroupé, vitrine, validation staff, composant mort retiré) — verrous `dashboard-*` (9) | 21/12/2026 |
| `ACCUEIL-GOUACHE` | Vitrine `sigilos.fr` en DA Gouache (hero + 3 illustrations, clair/sombre, verrou `vitrine-accueil-gouache`) | 21/12/2026 |
| `GAME-DATA-LISIBILITE` | Avis `isBounty` + curation protégée, icône succès « Donjon validé », crons silencieux sans neuf, data-watch vs passage précédent, journal Ladder par guilde, veille Discord jour J unique | 20/12/2026 |
| `NOM-DOFUSBOOK` | Nom retiré (#1635 + historique) ; relais = dofusbook-relay | 20/12/2026 |
| `HARNAIS-RENFORTS` | Boucle de vérification des tests, budgets de contexte testés, MCP Sentry lecture seule, note OpenCode V2 — verrou `harness-config` | 16/12/2026 |
| `OPS-RUNBOOK` · `RUSH-REVALIDATIONS` · `RUSH-UI-LIVE` | Ops VPS · 20 actions revalidées · UI (icônes, blocs ouverts, projection, temps réel, bloc sans verrou) — verrous **10 + 5 + 7** | 20/11/2026 |
| `MISSIONS-SONDAGES` | Visuels (Songes/Anomalies/familles), « Sans ping » publie l'annonce, embeds supprimés à la clôture, modale 3xl, éditeur UI (tokens/responsive/a11y) — verrous 18/6/4/9 · DofusDex 31/31, Ocre + parcours guidé & overlay 18/12 | 17/11/2026 · 3.8 + DA Dofus 18/12 |
| `ESSAI-NOTIF-DASHBOARD` | Fin d'essai — deux chemins couverts, idempotence corrigée (clé durable 90 j écrite après un envoi réussi), embed « Dashboard présent / pas de compte » (`buildTrialEndNotice`) — verrou `trial-end` **14** | 16/11/2026 |
| `STATS-RESTES-404` | Stats Guilde — 4 restes morts retirés (refresh `/stats`, RBAC, libellé, embed) · **308** `/stats` → accueil · `getGuildStats` autorise avant cache · **404** chartés (public/dashboard/visiteur) + log `warn` échantillonné — verrous `stats-page-removal` **15**, `not-found-log` **14**, `not-found-pages` **7** | 16/11/2026 |
| `TOUR-PUBLIC` | Tours publics — moteur unique (`TourProvider` : `scope="public"`, `storageScope`, phases `rushPublic`/`visitorSpace`) · règle pure `public-tour` · **15 ancres** `data-tour` guide Rush, **11** espace visiteur · profil visité une fois + rejeu dans Réglages, guide rejouable · bulle déslopée — verrous `public-tour` **19** + `tour-overlay-viewport` **7** | 16/11/2026 |
| `FUSION-SIGNALEMENTS` | Signalements — fusion `SystemIssue` → `SupportTicket` (`TicketOrigin`, `publicRef` `SIG-<n>`, backfill idempotent + filet SQL, tracker membre anonymisé, visiteur connecté, onglet Signalements, refonte tokens, drop `20270202000000`) — verrous **36** | 14/11/2026 |
| `RUSH-OCRE-DONJONS` | Rush — donjons ocre « capturé / à capturer » : règle pure `ocre-dungeons` (nom de boss normalisé, `unknown` sans capture), badge + bouton dans la carte partagée, ouverture de `OcreProgressModal` (dashboard) et `RushOverlayOcreModal` (overlay), `getDungeons` par donjon · **corrections 10/11** : `Dungeon.isOcreQuest` prioritaire (Meulou sans tag), `Fait / À faire` dans la fiche détail, pont `PublicOcreDungeonBridge`, modale publique portée dans la PiP, toasts d'overlay — verrou `ocre-dungeons` **19** | 10/11/2026 |
| `OVERLAY-NOTIFS` | Overlay — un seul endroit pour les notifications : `OverlayToastProvider` monté dans le portail public (Toaster dédié sous `data-da`), `portalContainer` sur `DialogContent` pour la modale Ocre publique dans la PiP, `notifyBlockDone` (bloc validé / Dofus obtenu) — verrou `overlay-notifications` **4** | 10/11/2026 |
| `RUSH-PREREQ-JUMP` | Overlay — saut vers un prérequis : cible par `milestoneId` + `seqId` (fail-closed), changement de bloc, focus dans le document PiP, toast « Revenir » (10 s), action de toast aux tokens DA — verrou `rush-overlay-jump` **11** | 22/11/2026 |

| `VISITEUR-NIVEAU` | Annuaire des visiteurs — filtre **métier + niveau minimum** (`?niveau=`, `level: { gte }`, bornes 1..200), 3ᵉ menu rendu **seulement** avec un métier, URL qui retire le niveau avec le métier · **UX** : option active marquée (fond `elevated`, coche, `aria-current`), menu refermé au clic — verrou `visitor-directory` **27** | 10/11/2026 |
| `AUDIT-13/11 · CSP · DURCISSEMENTS` | #1361 God/storage, #1362 AUD/SEC, #1363 ladder, #1364 cAdvisor, #1367 WS, #1485-#1487 guards/Caddy, #1631 CSP prod — détails `SECURITY.md` / journal | 13/11–18/12/2026 |
| `ESPACE-VISITEUR` (PV) | V1a→V1i, V2a/V2c/V2e/V2f, hub Communauté, échanges Metamob, Ocre ISO, Oméga, tour guidé, accueil Rush, V3 God visiteurs ; V2d abandonné | 15–18/12/2026 |
| `NOTIFICATIONS` | Centre de notifications du compte (signalements, changelog, news), N1→N4 + N2-bis | 15/11/2026 |
| `INSCRIPTIONS-CREATEUR` | Inscriptions par le créateur (#1613) : `QuickAddMember`/`MemberMultiPicker`, RBAC/Zod/rate-limit/notifications ; **21/12** : menu sans recherche, classe par membre icônée (validée roster, stockée) — 50 tests | 16/12 · 21/12/2026 |
| `DEMO-PUBLIQUE` | Démo `/demo` retirée le 20/12/2026 (routes, source, télémétrie, i18n) ; audit 21/12 : nettoyage confirmé | 02/10 → 20/12/2026 |
| `TICKETS-GOD` | Tickets d'exploitation God (`?tab=tickets`, catégories libres, runtime, CSAT, `ticket-bot`) — audit 21/12 : livré | 15/11/2026 |
| `RETENTION-LOGS · GOD-TELEMETRIE` | Rétention télémétrie 90 j / activité 365 j (lot A) · God télémétrie + vue d'ensemble (lots B/C) — audit 21/12 : livré | 16/11/2026 |

| `VISITEUR-OMEGA` | Niveaux Dofus — le ladder renvoie le **niveau Oméga** (128), pas le total : `src/lib/dofus-level.ts` convertit avec l'XP cumulée (> 4 716 600 000), stocke **200 + Oméga** (`dofusLevel` total, plafond 400) et affiche **« Ω 128 »** partout (annuaire, fiche, bandeau, ladder, alertes, mules, guide public) ; les lignes existantes (128 + `totalXp` déjà stocké) s'affichent juste sans resynchro — verrou `dofus-level` **8** + `ladder-snapshot` **8** | 11/11/2026 |

| `HEADBAR-EVENEMENTS` | Barre du haut : **visuel réel** des événements (donjon, titan, Kralamoure) dans le bouton et la liste, cluster de droite **sans contour imbriqué ni séparateur**, nom/rôle du profil tronqués — branche `feat/headbar-evenements-assets` | 04/11/2026 |
| `DJ-DA-LANDING` | Module DJ/Quête : **DA landing** appliquée (tokens seuls, un accent d'état), croix du tiroir qui ne recouvre plus « Ouvert », transfert de lead en `Select` maison, actions uniformisées, `SupportOrb` **sous** les modales — branche `feat/dj-da-landing` | 04/11/2026 |
| `STATS-MORTE` | Page morte « Stats Guilde » supprimée (**15 fichiers**) ; **`getGuildStats`/`QuickStatsRow` conservés** (accueil) · **2a** : clé `stats` retirée du registre/RBAC · **2b** : colonne `GuildModules.stats` **supprimée** (migration `20270125000300`), `RETIRED_MODULE_KEYS`, libellé legacy et asset retirés — branches `chore/remove-stats-page` / `chore/stats-phase2b` | 04/11/2026 |
| `AVATARS-DISCORD` | Avatars : `avatar-sync` n'écrit plus `null` (avatar Discord **officiel** `embed/avatars/{n}.png`), URL d'embed du cycle de vie réparée (elle concaténait une URL comme un hash), règle pure `resolveDiscordAvatarUrl` + verrous — branche `fix/avatars-discord-default` | 04/11/2026 |
| `RUSH-NOTES` | Notes Rush : siphon Tougli (**73 notes · 74 quêtes contraintes**) + analyse Dofusyelle, règle `rush-notes` (rattachement par nom, **10 tests**), **22 conseils** écrits ; notes de donjon laissées au rapport (mesure négative « Ali 57 ») — branche `feat/rush-notes` | 03/11/2026 |
| `RUSH-TEXTES` | Conseils du guide : **37 séquences « &n » corrigées** (règle `resolveQuestRefs`, **74** champs dataset + base, garde d'écriture), **Dofusyelle siphonné** (pas d'API) et **5 conseils corrélés** ; **aucune migration** — branche `fix/rush-textes` | 03/11/2026 |
| `RUSH-L1` | Alignement : source **`camp`/`name`** (67 lignes relisibles), palier **calculé** (`alignmentCountForCamp`, hors Ordres), reset **par cité** (`alignmentResetSeeds`) — branche `feat/rush-alignment-l1` | 02/11/2026 |
| `RUSH-S5-1` | `DofusProgressStrip` **supprimé** (0 import), `alignOrderReq` **ni lu ni écrit** (colonne conservée), un **rang ≠ une cité** (route fail-closed) — branche `fix/rush-code-mort-legacy` | 27/10/2026 |
| `RUSH-L3` | Modale d'accueil en **DA « Carnet »**, **3 étapes** (page « membres » retirée), **bloc « Métiers requis » supprimé**, classe manquante **dite et cliquable** (défaut 7), actions dans le contenu + fermeture (croix/Échap/fond) — PR #1228 / #1229 / #1230 | 02/11/2026 |
| `RUSH-L2` | Route **cité → Ordre → classe** (dashboard + overlay autonome), **chaîne des rangs** (`previousOrderRank`), **changement d'Ordre** (5 quêtes décochées, `resetRushOrderProgress`) — branche `feat/rush-route-l2` | 02/11/2026 |
| `RUSH-DA` | DA « Carnet de campagne » de l'overlay (matières, en-tête serif, chapitre, cartes, fiche, filtre Toutes/En cours/Verrouillées) + coches de ressources dans la fiche (valider coche tout, invalider décoche) — branche `feat/rush-da-carnet` | 02/11/2026 |
| `BOSS-BUTIN` | Fiches boss : butin le plus complet (`pickBestMonsterStatRow`), garde d'écriture, succès « Spécial » résolus, lot B (quêtes, Titan, raid, bloc de stats unique) — PR #1167/#1168 | 30/10/2026 |
| `RUSH-CONSTRUCTION` | Rush : drapeaux « En construction » **membres** vs **public** (`isPublicUnderConstruction`) + fondation du bloc B (`publicSlug`, `isPublished`) — PR #1152 | 29/10/2026 |
| `guildes-cycle-de-vie` | Suppression d'une guilde : bouton propriétaire, purge par cron, écran honnête, propriétaire resynchronisé ; **preuve de purge 90 j + activité réelle** le 02/11 · purge + orphelins + aperçu 21/12 (stockage, tables, réactivation) | 02/11/2026 |
| `limite-guildes` (LG) | Plafond de **2 guildes par utilisateur** : règle pure, migration, gardes G1→G6, écran + bandeau du portail, tiroir « Mes guildes », annonce du bot ; ordre autorisation → plafond → whitelist | 06/11/2026 |
| `G-STAND`/`G-ORPH` | Stand-by des groupes **+ contenu fantôme** (fermeture auto, reprise de lead, anonymisation à la purge) | 30/10/2026 |
| `RUSH-S1` | Siphon Tougli + trame Rush (outil hors dépôt : 530 quêtes, 99 donjons, export God) | 26/10/2026 |
| `RUSH-UI/S4` | Modale par Dofus + déslop du bandeau, identité de quête assistée, import dry-run, contraste des 24 accents | 26/10/2026 |

| `A` | Siphons game-data (A1 → A5) | 28/09/2026 |
| `B` | Membres `/admin/members` (B-1 → B-3) | 14/10/2026 |
| `X-1` | Sondages programmés | 13/10/2026 |
| `Y` | Rôles automatiques par ancienneté (Y-1 → Y-6) — audit code/perf/sécurité 21/12 : complet, seule limite > 5 000 membres consignée (rang 75) | 14/10/2026 |
| `W-1/W-2` | Observabilité Sentry (traces + runtimes) | 11/10/2026 |
| `T-1/T-2/T-2b/T-3` | Rush Sylvestre — affichage, temps réel, prérequis, studio God | 08/10/2026 |
| `V-A/V-B` | Rush Sylvestre — agrégation unique + ids/icônes | 10/10/2026 |
| `R-1 → R-4` | Raccord DofusDB (résistances, tacle/fuite, critiques, icônes) | 15/10/2026 |
| `STATS-1` | Socle de lecture des stats + 4 bugs d'exploitation (montures 5401, panoplies 9 406 PV, placeholder vert, inventaire siphon, statut PARTIAL, sorts communs officiels) — `fix/socle-stats-siphons`, **0 migration** | 26/10/2026 |
| `STATS-2` | Encyclopédie + Marché branchés sur le socle (`nativeEffects` résolus transmis par `/api/dofusdb/search`, `% Do Sorts/Armes/Mêlée` avec asset, `isStatBearingNativeEffect` écarte les métadonnées à valeur) **+ carte de build : les codes Dofusbook non-stat (`at` = attitude, `sp`) sortent de la liste chiffrée** — **0 migration** | 26/10/2026 |
| `DOFUSBOOK-2` | Stats Dofusbook : initiative et socles secondaires (détail dans `journal-sessions-2026.md`) | 25/10/2026 |
| `CAL-1` | Calendrier : statut décidé à un seul endroit + messages Discord | 25/10/2026 |
| `SLASH-1` | Commandes slash alignées sur Discord (2 PR) | 24/10/2026 |
| `DEMO S-0/S-1` | Démo publique — mesure + route `/demo` (retirée le 20/12/2026) | 02/10/2026 |
| `M-1 membres` | Deslop de l'annuaire (volet membres) | 05/10/2026 |
| `menage A/B-1` | 7 dépendances mortes + 24 fichiers morts | 19/10/2026 |
| `supply-chain` | Garde-fou des scripts d'installation npm | 19/10/2026 |
| `codeql` | XSS overlay + SSRF `redirect: error` | 19/10/2026 |
| `env-validation` (F8) | Validation d'environnement au démarrage (`instrumentation.ts`), fail-closed en prod, avertissement CSP | 19/10/2026 |
| `monitor-private` (F9) | Grafana retiré de l'exposition publique et du compose ; Prometheus interne épinglé v3.15.0 ; accès God — **déployé bêta `5b31ad0`** | 19/10/2026 |
| `node-runtime` | Runtime Node **épinglé** : `22.23.4` (correctif du 21/10) **puis `24.22.1` LTS active** le même jour — `.nvmrc` = source unique, `engines.node`, les 3 `FROM node:` des images, CI sur `.nvmrc`, verrou `node-runtime-pin`, procédure `docs/agents/node-runtime.md` + règle + skill · **CI verte sur Node 24** (suite + build) | 22/10/2026 |
| `god-system` | God → Système & Infra : CPU, RAM, disque, Redis, PostgreSQL, conteneurs, crons — **déployé bêta `5b31ad0`** | 19/10/2026 |
| `harnais H0-H7` | Roadmap unique, journal archivé, zone temp unique, 4 règles, 6 skills, 3 hooks, `.clineignore`, garde | 19/10/2026 |
| `seo-extraits-serp` | Extraits SERP bornés (`src/lib/seo.ts`, 60/155) : fiches boss, hub `/almanax`, 7 guides FR + garde `seo-serp-extraits` — **mesuré** : 6 156 impr. / 109 clics, guides = 44 % des clics | 20/10/2026 |
| `T-2c` · `V-G` · alignement (lots 1-5) | Rush — prérequis par id stable, liaison Metamob, modale d'alignement, `resolveRushRoute`, présence temps réel, jumelle God, reset d'alignement au changement de cité, arbre cité → Ordre | 20/10/2026 |
| `backup-fiabilite` | Sauvegarde R2 : preuve avant « réussi » (`pipefail`, marqueur `pg_dumpall`, `head-object`), rotation bornée (7 j + 3 mois + plafond 4 Go), restore honnête (`ON_ERROR_STOP`, `--from beta`) — branchée sur le plan **gratuit** | 29/10/2026 |


| `rush-consolidation` | Rush — siphon exhaustif des 2 sources (Tougli API + Dofusyelle) : séries **100 / 102** (Dofusyelle = préfixe exact de 99), 30 quêtes d'Ordre (palier dérivé par position), 19 classes, 1 085 contraintes inventoriées, **584** ressources (408 communes), 99 + 83 donjons (67 slugs), 62 succès ; **verrou de donjons** (requis/optionnel, multi-donjons) en règle pure + 12 tests | 21/10/2026 |
| `restore-db` (F7) | Restauration **prouvee** : banc d'essai jetable (compteurs source/copie), dumps portables `--if-exists`, GPG loopback, retention bornee -- 8 tables verifiees le 29/10 | 29/10/2026 |
| `ELEVAGE-ICONES` | Élevage — 228 icônes de montures **locales** (siphonnées) : plus de carré noir sur `/elevage` ; garde `elevage-mount-data` | 29/10/2026 |
| `DJ-CAP` | DJ/Quêtes — file d'attente sur groupe complet + décision **atomique** (sérialisable + rejeu, fin du 5/4) | 30/10/2026 |
| `DASH-IMG` | Présentation — images **contrôlées** : éditeur (URL/base64/collage) + règlement sans image côté serveur | 30/10/2026 |
| `rush-ressources` | Rush — ressources par quête : 81 séquences, 252 tags, 390 → 485 (`mergeItemTags`, script dry-run/`--sql`) | 04/11/2026 |
| `songes-cloture` | Songes — clôture : `abandonDreamRun` (garde d'état + purge du post Discord), calendrier J+7/15/20/21 réparé (activité réelle, `updatedAt` figé, `IN_PROGRESS` inclus), rattrapage des embeds orphelins, refus par cause + garde avant la modale | 05/11/2026 |
| `RUSH-MOVE` | Rush — déplacement de quête : action `moveRushSequence` (Zod borné 60/min, bloc cible relu dans le **même** guide, séparateur et bloc Conseil refusés, no-op si même bloc) qui n'écrit **que** `milestoneId` + `order` ; règle pure `nextSequenceOrder`, studio rebranché — verrou `rush-move-sequence` **10** | 05/11/2026 |
| `RUSH-NOTES-25` | Conseils — cibles sur **deux jeux** (dataset + base, `NoteTarget.questIds`, `scripts/correlate-rush-notes.ts`) : **25 notes** (19 Brâkmarien, 6 Bontarien), **2ᵉ passage = 0** ; reste **194** (98 Brâkmarien sans source) | 04/11/2026 |
| `BOSS-DOUBLE` | Succès — les doubles boss redeviennent cochables (`visibleDungeonAchievements`, rendu seulement s'il est le **seul** succès du donjon) + rattrapage idempotent `backfill-dungeon-completion` — verrous `dungeon-completion` **7** · `succes-ui-deslop` **4** | 25/10/2026 |
| `DOFUS-CAPS` | Builds — plafonds **12 PA / 6 PM / 6 PO / 6 invocations** (`src/lib/dofus-caps.ts`) appliqués à l'affichage, point excédentaire **dit** ; refus de variante motivé (`explainVariantRefusal`, 3 causes) — verrou `dofus-caps` **6** | 26/10/2026 |
| `DOFUSBOOK-FORCE` | Dofusbook — `force` de bout en bout (worker sans cache, TTL 60 s, `changed` renvoyé, stats `ii`/`ic` comptées) puis relais **redéployé** (`175b2e54`, en-tête `X-SigilOS-Cache`) — verrou `dofusbook-sync-force` **7** | 25-26/10/2026 |
| `DONJON-ETAT` | Rush — coche donjon de bout en bout : table `PlayerGuideDungeonState` (**une coche par quête × donjon**, migration `20270115000000`), refus à la validation (quête **et** bloc), décocher un donjon **dévalide** la quête | 21/10/2026 |
| `RUSH-OVERLAY-DONJON` | Overlay — verrou de donjons requis (`missingRequiredDungeons` + vignettes, clic ciblé), Toaster **dédié** dans le portail PiP, carte donjon refaite — verrou `rush-overlay-dungeon-gate` **12** | 22/10/2026 |
| `OCRE-VIGNETTES` | Quête Ocre — vignettes : l'image est résolue **par nom** dans `Archimonstre` puis proxifiée (espace apparence `?sprite=1`), au lieu de l'id Metamob (347 = introuvable, 2508 = un autre monstre) et de l'URL Metamob distante que `ocreMonsterImageUrl` refuse ; chaîne de repli extraite en règle pure `ocreMonsterThumbChain` (plus de 404 `.webp` par vignette) — verrou `rush-overlay-ocre` **46** | 09/11/2026 |
| `ROLES-ESSAI` | Cycle de vie — rôles Discord **optionnels** (essai, confirmé, retrait), réglage **Paramètres ▸ Fin d'essai**, règle pure `filterAssignableRoles` ; **V2** case « me montrer avant d'appliquer » (colonne `trialConfirmRoleChange`, migration additive) + garde fail-closed — verrous `assignable-roles` **7** · `trial-roles` **9** | 09/11/2026 |
| `SENTRY-BRUIT-METAMOB` | Bruit Sentry — un **429 Metamob** (cas prévu, la file se met en pause via `retryAfterMs`) n'est plus loggué en `error` ; le calendrier et les événements **déchiffrent** la clé API avant `/v1/kralove` (elle partait chiffrée ⇒ **400**) et l'échec Krala passe en `warn` (config utilisateur / amont) — verrou `sentry-bruit-metamob` **3** | 09/11/2026 |
| `OCRE-VIGNETTES-ISO` | Quête Ocre — **une seule conversion** (`toOcrePanelData`) sur **toutes** les surfaces : la page du guide et le bandeau « par Dofus » passaient les monstres bruts, donc `imageUrl` n'existait jamais et la vignette retombait sur `.webp`/`.png` (404). Le proxy `/api/assets-dofus` **logge désormais la cause** d'un échec de téléchargement (mesure : tous les sprites renvoient le placeholder 1×1 alors que l'amont répond 200/~20 Ko) — verrous `rush-overlay-ocre` **48** · `assets-dofus-diagnostic` **2** | 09/11/2026 |
| `RUSH-TOUGLI-ENRICHI` | Rush — **Touglie enrichi Dofusyelle** (`enrichFromYelle`), archivage `archive-rush-guide.mjs` ; importé en local, archive **108/492**, VPS à faire | 17/11/2026 |
| `OCRE-CIBLES-DIAG` | Quête Ocre — le proxy images est **réparé** (le conteneur redéployé rend **5 482 o** en `image/webp`, plus aucun `[assets-dofus]` d'échec) ; `getMyOcreProgress` **nomme** les cibles sans image (log : **4** sur 337 — les Blops royaux) et le chargement d'`Archimonstre` **ne filtre plus par `type`** (la clé est le nom) — verrou `rush-overlay-ocre` **49** | 09/11/2026 |
| `SENTRY-TRI-16-11` | Tri Sentry — bruit mesuré filtré (Auth.js, réseau, images, gardes, tunnel) et impact client opaque (`setUser`) — verrou `sentry-bruit-mesure` **10** | 16/11/2026 |
| `HYDRATION-PIP` | Hydratation **1M/2T** — cause mesurée (Playwright + Chrome headless) : `isDocumentPipSupported()` lu **pendant le rendu** ⇒ serveur « Mini-fenêtre flottante » vs Chrome « Fenêtre PiP détachable » + badge (React **#418**) ; capacité posée dans un `useEffect` (bannière raid + tiroir de stratégie), **vérifié après déploiement bêta** (sonde : zéro #418) — verrou `hydration-pip-capability` **3** | 16/11/2026 |
| `SUCCES-CANONIQUE` | Coches unifiées sur `UserDungeonProgress` + backfill idempotent — verrou `boss-achievement-check` **17** | 19/11/2026 |
| `RUSH-BLOC-I` | Succès de donjon : `+` requis/résolu, modale pleine + mini PiP, guest lecture seule — verrous `rush-dungeon-achievements` **39** | 19/11/2026 |
| `RUSH-DONJONS-ALIAS` | Donjons — 3 alias mesurés, plafond d'import 12 → 40, `dungeonIds` complétés (4 quêtes, **21 ids**) — verrou `rush-dungeon-names` **11** | 19/11/2026 |
| `RUSH-BLOC-J` | « Progression Donjons » : vue par donjon × étape (occurrences), filtres état/étape/repères, agrégat membres / visiteurs consentants, entrée dashboard + public + overlay — verrous `rush-dungeons-overview` **16** | 19/11/2026 |


| `harnais-discord` | Harnais — règle scopée `docs/agents/rules/06-discord.md`, skill `discord-api`, §0 de `docs/agents/discord-module.md` : « une donnée absente n'est pas une impossibilité » | 24/10/2026 |
| `PROD-MIGRATIONS` | Prod — ordre des migrations réparé (`add_component_stats` altérait une table créée un mois plus tard) : **32 migrations** appliquées, 6 conteneurs `Healthy` en Node 24.22.1, `api/health` 200 | 22/10/2026 |


## 6. Archives et mémoire froide

- `docs/agents/journal-sessions-2026.md` — **171 blocs de session** + ancien backlog, conservés pour la mémoire du projet ; **ne pas lire au démarrage**.
- `docs/agents/archive/FILE-EXECUTION-2026-10-15.md` — ancien ordre (étapes 1 → 64). **Les numéros d'étape sont historiques** : utiliser les IDs ci-dessus.
- `docs/agents/archive/BRIEF-REPRISE-2026-10-14.md` — fil des demandes et décisions du 14/10.
- `docs/agents/archive/session-amorce-2026-09.md` — remplacé par `AGENTS.md` + `docs/agents/harnais.md`.
- `src/temp/archive/` — corpus volatil (audits 20/09, maquettes, siphons) déplacé, **jamais versionné**.
- Volume Docker `grafana_data` conservé (non monté) — suppression seulement sur accord explicite.
- `src/temp/archive/audit-2026-09/` — corpus d'audit déplacé le 19/10/2026 (non versionné).

## 7. Tenue de cette feuille

1. Un chantier livré → sa ligne **sort** et rejoint le §5 (une ligne, sans récit).
2. Un nouveau chantier → une ligne au §1/§2/§3 + un plan durable dans `docs/plans/`.
3. Aucune session ne s'écrit ici : le récit va dans `activeContext.md` (6 blocs), l'historique dans le journal.
4. Garde automatique : `docs/ROADMAP.md` doit rester **< 60 Ko** (`tests/unit/harness-config.test.ts`).
5. **Les rangs sont stables** : un chantier livré laisse un trou dans la numérotation, il n'est pas réattribué (les décisions citent les rangs).
