# 🧭 Guides autonomes — DofusPlanet, zones/Dofus, parcours et DofusDex v2

> **Statut** : cadrage du 20/12/2026 (étude DofusPlanet + comparaison Ganymède GP0), **aucun code produit commencé**. L'ordre et les rangs vivent dans `docs/ROADMAP.md` (rang 71, plus rang 25 `acquisition` et plan `PLAN-REFONTE-OBJECTIF-DOFUS.md` §6 bis).
> **Sources de vérité** : `docs/ROADMAP.md` (ordre), ce fichier (données & lots), `PLAN-PUBLIC-V2.md` (pages publiques), `PLAN-REFONTE-OBJECTIF-DOFUS.md` §6 bis (DofusDex v2).

---

## 1. Origine et objectif

DofusPlanet ferme en **février 2027** (annonce du développeur sur Discord, non affichée sur le site). Le site n'est pas repris : on récupère ce qui est utile pour construire nos propres **guides autonomes** (alignements, zones, dimensions, guides transverses, parcours), en respectant les données et nos prérequis. Ganymède GP0 (156 étapes, 89 sous-guides absents, 1 086 images distantes) ne sert que d'**inspiration de structure** (paliers, optionnel, bonus métiers/équipement, fil Tour du Monde).

**Garde-fous** : ne pas copier l'ordre ni les textes de DofusPlanet ou Ganymède ; les guides restent des **infos**, jamais des blocages ; aucun artwork Ankama ; pas de compte partagé.

---

## 2. Mesures DofusPlanet (dump local du 20/12/2026)

Corpus non versionné dans `src/temp/dofusplanet/` — **seule copie**, à préserver avant tout ménage de `src/temp` :
- `dofusplanet-raw-2026-12-20.json` (1,88 Mo), `analyse.json`, `_analyse.mjs`, `memo-2026-12-20-dofusplanet-siphon.md`, `ganymede-gp0-2747.json`.

Contenu utile :
- **Guide optimisé 1 → 200** : 1 182 étapes, 18 paliers (20 → 200), **1 048 quêtes distinctes** (100 % mappées sur `quest-names.json`), 13 donjons, 356 conseils éditoriaux (35 739 caractères), 20 étapes `tdm` / 24 `tdd`, 31 étapes donjon ; dernière MàJ 04/07/2026. 375 quêtes dans le DofusDex, 465 dans le Rush, 583 hors Rush. 5 écarts de prérequis sur 692 arêtes simples (1620←1619, 1527←1523, 2010←624, 2122←2121, 2040←2039).
- **Besoins ressources** : **186 quêtes** avec besoins (159 réf. objets / 134 objets distincts, 34 réf. donjons / 25 distincts) — utile pour DofusDex v2 item 5 et les guides.
- **Catalogue** : 1 976 quêtes = mêmes ids que `quest-names.json` ; **43 catégories** (zones, alignements, Almanax, avis, Krosmoz…) ; `criterion` complet pour 1 976 quêtes (PL, Qf, Qa, Ad, Pr, Ps, Pa, Sc…).
- **Écarté** : donjons/succès (nos 207 donjons et 2 857 succès couvrent), pages Dofus (sous-ensemble de nos 31), alignements comme dataset séparé.
- **Ganymède GP0** : 156 étapes, 95 064 caractères, 1 086 images distantes, 89 sous-guides absents. Retiré du code (L7 #1602). À récupérer GP1–GP89 seulement si les exports existent encore.

---

## 3. Décisions à prendre avant le POC

1. **D6** : ordre des lots SEO + règle « une page n'entre au sitemap que si elle porte de la donnée réelle » (la bêta est déjà indexée, la prod reste en standby).
2. **Progression des guides autonomes** : indépendante par guide (choix proposé) ou partagée entre guides ?
3. **Moteur** : réutiliser `OptimizedGuide`/`GuideSequence`/`PlayerGuideProgress` (zéro migration, mais `rush-sylvestre` est câblé en dur partout) ou **moteur léger dédié** (route + composant simples + table additive) ?
4. **Développeur DofusPlanet** : demander un accord/mention et un éventuel export de progression (pas fait).
5. **Sous-guides Ganymède** : demander/récupérer GP1–GP89 s'ils existent (pas fait).

---

## 4. Lots proposés

### Lot 0 — normaliser et figer le dataset
- Nettoyer catégories, critères complets, ordre factuel du guide optimisé, besoins `needs` dans un dataset versionné hors dump brut ; script de génération testé ; textes et images DofusPlanet non copiés.
- Recalculer l'ordre avec `quest-prerequisites.json` (corriger les 5 écarts) ; vérifier la fraîcheur (guide 04/07 vs jeu 18/12).

### Lot 1 — POC Alignements Bonta & Brâkmar (prioritaire)
- Deux guides standalone dans le hub `/dashboard/[guildId]/quetes-dofus` (section « Guides autonomes »), route dédiée `/quetes-dofus/guides/[slug]` (ne pas toucher `/guide/[slug]` qui porte le Rush).
- Données : Bonta 115 quêtes (105 déjà ordonnées, 106 étapes), Brâkmar 120 (109 ordonnées, 110 étapes), séries disjointes (`Ps=1/2`), prérequis/niveaux/donjons ; 10/11 quêtes restantes placées via `criterion`.
- Coche par personnage (principal + mules), indépendante du Rush/Dofus ; cartes hub groupées (Alignements · Zones · Dimensions · Tours) avec barre de progression.

### Lot 2 — Guides par zone / dimension & transverses
- 1re vague : **Frigost** (228 quêtes), **Saharach** (36), **Pandala** (55), **Astrub/Incarnam** (50/24).
- Puis Sufokia, Cania, Sidimote, Wabbits, Otomaï, Amakna, Enutrosor, Srambad, Xélorium, Ecaflipus, Eliocalypse, Fratrie, Écailles, Krosmoz.
- Zones non couvertes par DofusPlanet (ordre à calculer nous-mêmes) : Vulkania, Nowel, Pwâk, Osavora, Atoll, Cauchemar des Ravageurs, Forêt Maléfique, Temporis.
- Exclure Almanax, avis de recherche, quêtes de temple, tutoriel, événements.
- Guides transverses : **Tour du Monde** (flags `tdm`) et **Tour du Donjon** (flags `tdd`).
- Par étape : quête (id DofusDB), niveau, prérequis (« À terminer avant »), donjon(s), ressources `needs`, liens DPLN/DofusDB, conseil réécrit.

### Lot 3 — Parcours 1 → 200 & orchestration (plus tard)
- Guide atomique à partir du guide optimisé (1 182 étapes / 1 048 quêtes), ordre recalculé, 356 conseils réécrits, fraîcheur 3.8.
- Couche méta inspirée GP0 : paliers, optionnel, bonus métiers/équipement (Chasseur, Paysan, Alchimiste, stuff par palier), TdM/TdD ; guide complet « orchestré » = agrégateur de nos guides + bonus, texte/DA SigilOS.

### Lot 4 — Expérience & branchements
- Section « Guides autonomes » dans le hub ; « Ce que tu peux faire maintenant » (graphe de prérequis).
- Vue guilde « qui a besoin du même donjon » + création d'une sortie Discord (existe pour Dofus/Rush, à étendre).
- Liens donjon/boss/simulateur/butin depuis les étapes ; ressources à prévoir agrégées avec quantité manquante ; overlay/PiP pour les nouveaux guides.

### Lot 5 — DofusDex v2 (backlog séparé, `PLAN-REFONTE-OBJECTIF-DOFUS.md` §6 bis)
1. Prérequis hors trame avec icône Dofus + retour ancré ;
2. reprise quand plusieurs jalons sont cochés ;
3. overlay avec menu amont des 31 Dofus + retour ;
4. donjons manquants / Totem de Mainmane / exceptions ;
5. position exacte + carte + zaap + ressources + liste donjons (894 sans source, ne rien inventer) — les `needs` DofusPlanet accélèrent les ressources ;
6. **DofusDex dans l'espace visiteur public connecté** (vue communautaire limitée aux membres publics du même serveur, consentement/visibilité) ;
7. tests/garde-fous.
- Les guides par zone/Dofus réutilisent le même socle et la même exigence d'isolation serveur.

### Lot 6 — Public, SEO et réfugiés DofusPlanet
- **Lot A** : fiches par Dofus en public (lecture sans compte, coche locale, compte Discord pour synchroniser) — **fusionné avec DofusDex v2 item 6**.
- **Lot B** : pages publiques par zone et par succès.
- **Lot D** : une URL par Dofus, zone et quête + données structurées + sitemap (bêta déjà indexée ; D6 à trancher).
- **Lot E** : page « Tu venais de DofusPlanet ? » avant février 2027 + cochage rapide/import. Pas d'export officiel : demander au dev ou script d'export personnel (non construit) ; mapping par `gameId` DofusDB ; annonce Discord/Reddit.

---

## 5. Données & technique

- `quest-names.json` (1 976 quêtes), `quest-prerequisites.json` (1 984 quêtes, 990 avec prérequis, 1 187 arêtes), `achievements.json` (2 857 succès), `dungeon-monsters.json` (207 donjons), `dofusdex.json` (31 progressions / 116 étapes / 109 prérequis / 793 objectifs).
- `src/temp/dofusplanet/dofusplanet-raw-2026-12-20.json` : source brute à normaliser puis archiver/figer (jamais committée telle quelle).
- UI hub : `src/components/dofus-quests/DofusQuestHub.tsx` ; routes `src/app/dashboard/[guildId]/quetes-dofus/...` ; Rush partagé (`RushTimelineClient`, `GuideOverlayClient`, actions `optimized-guide-actions.ts`).
- Tests attendus : ordre recalculé, aucune quête perdue, progression par personnage isolée, route dédiée, aucun texte DofusPlanet copié, isolation serveur du DofusDex visiteur.
