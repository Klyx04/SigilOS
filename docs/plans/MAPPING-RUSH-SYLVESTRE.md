# Cartographie Comparative & Trame Complète : Dofusyelle vs Tougli RSA

> ⚠️ **Audit exhaustif du 22/12/2026 (corrigé après revue)** : le **Dofus Argenté n'est requis qu'en objet** (échangeable après 124 jours ; ses 58 quêtes ne sont pas obligatoires si on le possède) et `2051 Le silence est d'Aure` est **hors route** (piège : ne pas la lancer avant `2136`). Le **Dofus des Veilleurs n'est pas requis** pour le Sylvestre ; du bloc Veilleurs, seules les quêtes `1484-1486` (`D'un monde à l'autre`) restent requises via Dom de Pin. Voir `docs/plans/RUSH-DEVELOPPEMENT-SUITE.md` (MàJ 22/12/2026).

> **Objectif :** Fusionner la route de rush hyper-optimisée de **Dofusyelle** (57 étapes chronologiques de mutualisation de donjons et allers-retours) avec l'exhaustivité modulaire de **Tougli RSA** (arbre d'alignement Bonta/Brâkmar, 6 ordres, fiches de monstres et combats solo) pour créer la **Trame Ultime du Rush Sylvestre** dans SigilOS.

---

## 1. Vue d'ensemble & Chiffres Clés

| Indicateur | Dofusyelle (Laniyelle & Marcellusito) | Tougli RSA (Barbofus) | Trame Fusionnée SigilOS |
|---|:---:|:---:|:---:|
| **Format** | 57 étapes chronologiques de Rush | 35 chapitres thématiques linéaires | **57 jalons chronologiques avec sous-branches** |
| **Nombre total de quêtes** | **360** quêtes distinctes (384 lignes) | **529** quêtes distinctes (530 occurrences) | **Trame Dofusyelle + référentiel Tougli** |
| **Quêtes communes** | 341 quêtes (98.5% du guide Yelle) | 341 quêtes | **100% du parcours optimal** |
| **Alignement Cité** | 🔴 **Bonta imposé** (+ protecteur Djaul) | 🟢 **Arborescence Bonta OU Brâkmar** | 🟢 **Sélecteur dynamique Bonta / Brâkmar** |
| **Ordres de Cité** | Ordre non paramétrable | 🟢 **6 Ordres complets** (rangs 1 à 5) | 🟢 **Sélecteur dynamique d'Ordre (1 à 6)** |
| **Mutualisation Donjons** | 🟢 **40 saves de donjons calculées** | 🔴 Aucune mutualisation (donjons en fin de Dofus) | 🟢 **Saves & Arrêts stratégiques intégrés** |
| **Préparation en amont** | 🟢 **21 points clés** (métiers, dalles Henual, items) | 🔴 Aucune checklist pré-rush | 🟢 **Checklist Pré-Rush intégrée** |
| **Ressources globales** | 531 lignes / **472** ids distincts | **520** ids (dont Kamas) | **union 584 ids** (408 communs) |

---

## 2. Concordances et Divergences Fondamentales

### A. Ce qui concorde parfaitement (Le socle commun)
Les 341 quêtes communes couvrent l'intégralité des prérequis obligatoires pour le Dofus Sylvestre :
1. **Les Dofus Primordiaux :**
   - Émeraude (Bandits de Cania, Merlan, etc.)
   - Pourpre (Tablettes de Totankama, Minotoror, etc.)
   - Turquoise (Donjons scores et boss)
   - Ocre (Éternelle Moisson / Kralamoure géant)
   - Ivoire (Alignement 100, quêtes d'ordres, Dardondakal)
   - Ébène (Songes Infinis, Dazak, Crocobur)
2. **Les séries secondaires indispensables :**
   - Dofus des Veilleurs (série dimensionnelle)
   - Frigost 1, 2, 3 (Monologue du vaccin, Âme de Glace, etc.)
   - Pandala : Domakuro, Dorigami, Dofus Tacheté
   - Ocre d'Ambre & Quêtes de Silvosse
   - Eliocalypse : Résonance & L'avenir du futur
   - Les 4 Cavaliers de l'Eliocalypse (Servitude, Misère, Corruption, Guerre)
   - Archipel de Valonia (Lances de Wukin/Wukang, Ilyzaelle)
   - Ravageurs & Ravagés
   - Dofus du Cauchemar & Dom de Pin

---

### B. Ce qui diverge (Les optimisations exclusives Dofusyelle)

Dofusyelle ne suit **PAS** l'ordre des Dofus un par un. Il les découpe pour mutualiser les donjons et les zones géographiques :

1. **Les Arrêts Stratégiques ("Stops de Donjon") :**
   - **Stop Damadrya :** Dofusyelle stoppe la quête *Ocre d'Ambre* (Étape 10) devant Damadrya pour n'entrer dans le donjon qu'à l'Étape 13 avec les quêtes du *Domakuro* (*Le saule du promeneur*).
   - **Stop Kanigroula :** Arrêt à l'Étape 15 (*Dofus Turquoise*), repris à l'Étape 21 (*Alignement Bonta 65-70*) et l'Étape 22 (*La voyageuse imprudente*). **Un seul donjon Kanigroula pour 3 séries de quêtes !**
   - **Stop Korriandre :** Arrêt à l'Étape 23 (*Turquoise*), mutualisé à l'Étape 24 (*Bonta 70-85*) et l'Étape 25 (*Silvosse*).
   - **Stop Chêne Mou :** Quêtes de Silvosse stoppées au Chêne Mou (Étape 11) et groupées plus tard.
   - **Stop Koumiho :** Groupage Domakuro + Ocre d'Ambre (Étape 16-17).
   - **Stop Donjons Fri 3 / Necronyx :** Groupage des drops de sacrifices (*L'arme fatale*) directement dans les salles de Missiz Frizz, Tal Kasha, Nileza et Dazak (Étape 33).

2. **Les "Skips" & Raccourcis de Rush :**
   - **Dofus Argenté esquivé :** Dofusyelle évite l'Argenté intégral (*"Esquiver l'argenté comme des GOAT"*), en ne faisant que la *Grande Bibliothèque* et les quêtes strictes d'accès.
   - **Lumière sur l'Ombre tronqué :** Fait uniquement jusqu'à l'accès de la grotte de glace, pas en entier.
   - **Dépôt de ravitaillement tronqué :** Arrêté dès que *Chaud du slip* est validé pour enchaîner sur *Mission Solution*.
   - **Contournement Donjon Meno :** À l'Étape 52 (*Dofus Ivoire - Une voie de cristal*), **ne pas refaire le donjon Meno** mais simplement parler au Pichon devant le donjon !
   - **Éviter le piège de Rathrosk :** À l'Étape 54 (*Six sur Six*), **NE PAS LANCER "Le Silence est d'Aure"** en parlant à Rathrosk.
   - **Piège de dialogue des Sages Wabbits :** À l'Étape 37 (*Dofus Tacheté*), attention au choix de dialogue sous peine de **30 minutes de blocage forcé**.

3. **L'alerte critique "Pixel Perpétuel" :**
   - Dofusyelle prévient dès l'Étape 1 : lancer immédiatement la quête *"Chaque chose en son temps"* dès qu'une anomalie temporelle ouvre sur le serveur pour drop le *Pixel Perpétuel*, sous peine de se retrouver **complètement bloqué à l'Étape 58** (Cauchemar). Tougli ne mentionne pas ce blocage temps-réel.

---

### C. Ce que Tougli apporte de supérieur (L'arborescence complète)

1. **La branche Brâkmar complète :**
   - Dofusyelle ne détaille que la route Bonta. Tougli fournit le mapping 1-to-1 de toutes les quêtes d'alignement Brâkmarien pour chaque palier (1-20, 21-40, 41-65, 66-85, 86-100).
2. **L'arbre des 6 Ordres (Rangs 1 à 5) :**
   - **Bonta :** Cœur Vaillant (CV), Œil Attentif (OA), Esprit Salvateur (ES).
   - **Brâkmar :** Cœur Saignant (CS), Œil Putride (OP), Esprit Malsain (EM).
   - Chaque ordre a ses propres PNJ, combats spécifiques et donjons requis (ex: Ougah pour CV).
3. **Fiches techniques détaillées par quête :**
   - Monstres avec PV, liens Dofensive, combats tactiques solo identifiés (ex: combat Tarche, combat Crocobur, combat Maimane).

---

## 3. Matrice de Concordance : 57 Étapes Dofusyelle ↔ Chapitres Tougli

| Étape Yelle | Titre Étape (Dofusyelle) | Catégorie | Chapitre Tougli Correspondant | Donjons & Mutualisations Clés |
|:---:|---|---|---|---|
| **1** | Avant de commencer | Départ | *Préparation / Notes* | Alerte Pixel Perpétuel + Moisson / Krala |
| **2** | Quêtes Incarnam, Astrub, Pandala | Départ | [1] Incarnam, [2] Astrub, [3] Prérequis | Kankreblath, Aventure Miniature |
| **3** | Alignement 1 (Tarche) | Alignement | [4] Veilleurs, [5] Alignement 1/4 | Quête de classe + Entraînement Tarche |
| **4** | Frigost 1 (Vaccin & Lac) | Frigost | [19] Frigost, [4] Veilleurs | Mansot Royal (opti Chasseurs + Pêche) / 20h impératif |
| **5** | Quêtes Sidimote | Sidimote | [4] Veilleurs | **Stop devant le Meulou** |
| **6** | Frigost 2 (Dépôt & Solution) | Frigost | [19] Frigost | Mansot Royal + Ben le Ripate |
| **7** | Dofus des Veilleurs 1 | Veilleurs | [4] Dofus des Veilleurs | Donjons dimensions & zones |
| **8** | Dofus Pourpre 1 (Labyrinthe) | Pourpre | [7] Dofus Pourpre | Minotoror, Dragon Cochon |
| **9** | Dofus Émeraude | Émeraude | [6] Dofus Émeraude | Bandits de Cania (cartes) + captures boss |
| **10** | Ocre d'Ambre 1 | Ocre Ambre | [16] Ocre d'Ambre | **Stop devant Damadrya** |
| **11** | Quêtes de Silvosse 1 | Silvosse | [21] Silvosse | **Stop devant le Chêne Mou** |
| **12** | Alignement 33 à 65 | Alignement | [5] Alignement 1/4 & [8] Alignement 2/4 | Bonta 33-65 (ou Brâkmar 33-65) |
| **13** | Pandala - Domakuro 1 | Pandala | [20] Pandala | **Donjon Damadrya** (valide Ambre 1 + Domakuro) |
| **14** | Dofus Pourpre 2 (Fin) | Pourpre | [7] Dofus Pourpre | Fin Dofus Pourpre |
| **15** | Dofus Turquoise 1 | Turquoise | [9] Dofus Turquoise | **Stop devant Kanigroula** |
| **16** | Ocre d'Ambre 2 | Ocre Ambre | [16] Ocre d'Ambre | **Stop devant Koumiho** |
| **17** | Pandala - Domakuro 2 | Pandala | [20] Pandala | **Donjon Koumiho** (valide Domakuro + Ambre 2) |
| **18** | Pandala - Dorigami | Pandala | [20] Pandala | Donjons Pandala 2 + obtention Dorigami |
| **19** | Dofus Tacheté 1 & Moine | Tacheté | [20] Pandala | **Stop devant les donjons Wabbit/Pandala** |
| **20** | Ocre d'Ambre 3 (Fin) | Ocre Ambre | [16] Ocre d'Ambre | Fin Dofus Ocre d'Ambre |
| **21** | Alignement 65 à 70 | Alignement | [8] Alignement 2/4 | Alhyène en extérieur + **Stop Kanigroula** |
| **22** | La voyageuse imprudente | Annexes | [8] Alignement 2/4 | Chachyène de vie + **Stop Kanigroula** |
| **23** | Dofus Turquoise 2 | Turquoise | [9] Dofus Turquoise | **Donjon Kanigroula fait !** + **Stop Korriandre** |
| **24** | Alignement 70 à 85 + Ordre 4 | Alignement | [11] Alignement 3/4, [14] Ordres | **Stop Korriandre** (Ali) + **Stop Ougah** (Ordre) |
| **25** | Quêtes de Silvosse 2 | Silvosse | [21] Silvosse | **Stop Korriandre** |
| **26** | Dofus Turquoise 3 (Fin) | Turquoise | [9] Dofus Turquoise | **Donjon Korriandre fait !** + Fin Turquoise |
| **27** | Frigost - Mission Solution | Frigost | [19] Frigost | Blérice de Mission Solution |
| **28** | Eliocalypse : Résonance | Eliocalypse | [23] Eliocalypse : Résonance | Résonance + L'avenir du futur |
| **29** | Quatre sur six | Annexes | [17] Quatre sur six | 10 quêtes de la série |
| **30** | Fratrie des oubliés | Annexes | [17] Quatre sur six | **Stop au Fléau de Burin** (Volkaragnar) |
| **31** | Zone Dazak 1 | Dazak | [12] Dofus Ébène | Stop drop zone Missiz Frizz |
| **32** | Frigost : L'Âme de glace | Frigost | [19] Frigost | Poursuite jusqu'au Nileza |
| **33** | Quêtes Necronyx | Necronyx | [12] Dofus Ébène | **Stop sacrifices** (mutualisés Missiz, Tal Kasha, Dazak) |
| **34** | Alignement 85 à 99 | Alignement | [13] Alignement 4/4 | Bonta 85-99 (ou Brâkmar 85-99) |
| **35** | Zone Dazak 2 (Fin) | Dazak | [12] Dofus Ébène | Fin série Dazak |
| **36** | Valonia 1 | Valonia | [26] Valonia | **Stop drop lances Wukin/Wukang** |
| **37** | Dofus Tacheté (Fin) | Tacheté | [20] Pandala | ⚠️ Attention dialogues Sages (sinon 30m blocage) |
| **38** | Valonia 2 | Valonia | [26] Valonia | **Stop Ilyzaelle** |
| **39** | Les 4 Cavaliers | Cavaliers | [27] à [33] Cavaliers (Misère, Corruption, Servitude, Guerre) | 17 quêtes complètes des 4 cavaliers |
| **40** | Valonia 3 (Fin) | Valonia | [26] Valonia | Fin série Valonia |
| **41** | Le poids de son regard | Ébène | [12] Dofus Ébène | **Stop aux Songes Infinis** |
| **42** | Dofus Ébène 1 | Ébène | [12] Dofus Ébène | Songes terminés |
| **43** | Grobelin & Silvosse | Silvosse | [21] Silvosse | Gobstination d'un Grobelin |
| **44** | Quêtes Ravageurs | Ravageurs | [25] Ravageurs | Prérequis Dom de Pin |
| **45** | Dofus Cauchemar 1 | Cauchemar | [24] Ravagés | Jusqu'aux totems de Maimane |
| **46** | Alignement 100 + Ordre 5 | Alignement | [13] Alignement 4/4, [14] Ordres | Passage 100 + Ordre 5 (prérequis Ivoire) |
| **47** | Prérequis Dofus Ivoire | Ivoire | [15] Dofus Ivoire | Nimotopia + Sufokia |
| **48** | Fin Arme Fatale & Ébène | Ébène | [12] Dofus Ébène | Fin drop sacrifices + Crocobur |
| **49** | Dofus Cauchemar (Fin) | Cauchemar | [24] Ravagés | Obtention du Cauchemar |
| **50** | Silvosse 3 | Silvosse | [21] Silvosse | Qui nous protège des protecteurs |
| **51** | Dofus Ébène (Fin) | Ébène | [12] Dofus Ébène | Obtention du Dofus Ébène |
| **52** | Dofus Ivoire (Fin) | Ivoire | [15] Dofus Ivoire | ⚠️ *Une voie de cristal* : parler au Pichon extérieur ! |
| **53** | Frigost : Chaud et Froid | Frigost | [19] Frigost | Fin de l'Âme de Glace |
| **54** | Six sur Six | Six sur Six | [34] Six sur Six | ⚠️ **NE PAS LANCER "Le Silence est d'Aure"** |
| **55** | Silvosse (Final) | Silvosse | [21] Silvosse | Le secret des Dofus Prologue |
| **56** | Dofus Dom de Pin | Dom de Pin | [34] Six sur Six | Obtention Dom de Pin |
| **57** | Dofus Sylvestre (Apogée) | Sylvestre | [35] Dofus Sylvestre | Récupération du Dofus Sylvestre ! 🏆 |

---

## 4. L'Arbre des Alignements & Ordres (mesuré le 21/10/2026)

> **Correction du 21/10/2026** — cette section annonçait « Bonta (70 quêtes) / Brâkmar (70) » et des
> tranches `1-33 / 34-65 / 66-85 / 86-100`. **Les deux sont faux** : mesuré aux sources (API Tougli
> `100-quetes-alignement-bontarien` / `-brakmarien`, Dofusyelle, pages NOOBS), c'est **100 / 102** et
> les paliers sont **20 / 40 / 60 / 80 / 100** (ils ne découpent pas la liste : ils verrouillent les
> quêtes d'Ordre).

Dans SigilOS, la trame permet à l'utilisateur de basculer dynamiquement son Alignement (**Bonta** ou **Brâkmar**) et son **Ordre** (1 à 6) :

```mermaid
graph TD
    A["Choix de Cité"] -->|Bontarien| B["Bonta — série de 100 quêtes"]
    A -->|Brâkmarien| C["Brâkmar — série de 102 quêtes"]

    B --> B0["Prérequis communs (11 lignes) : 1958 → 1959 → 2009 → [classe] → 1960 → 1962 → 2149 → 827 → 703 → 1858 → 1859"]
    C --> C0["Les MÊMES 11 prérequis, y compris le choix de classe"]

    B --> O_B["Choix Ordre Bonta (palier 20)"]
    O_B --> CV["Cœur Vaillant — 433 · 109 · 120 · 421 · 1916"]
    O_B --> OA["Œil Attentif — 435 · 110 · 122 · 425 · 1918"]
    O_B --> ES["Esprit Salvateur — 434 · 111 · 121 · 423 · 1917"]

    C --> O_C["Choix Ordre Brâkmar (palier 20)"]
    O_C --> CS["Cœur Saignant — 436 · 112 · 123 · 422 · 1919"]
    O_C --> OP["Œil Putride — 438 · 113 · 125 · 426 · 1921"]
    O_C --> EM["Esprit Malsain — 437 · 114 · 124 · 424 · 1920"]
```

**Le palier n'est pas une tranche de la liste** : chaque branche d'Ordre contient **5 quêtes, dans
l'ordre des paliers** (20 → 100). Il se **dérive par position**, jamais par comparaison de libellé
(« Espion Silencieux » côté Tougli vs « Espion silencieux » dans `ORDERS`).


---

### 4.1 Les 19 variantes de classe (une seule substitution dans tout le guide)

Le seul point de variation de classe est un nœud `choice id=16` sous le titre **« Astrub »** :
19 branches `Classe=` → **1 quête remplacée**. Vérifié : aucun autre `Classe=` dans les 678 nœuds.

| Classe | Quête substituée |
|---|---|
| Féca | `[1963] Tournée d'inspection` |
| Osamodas | `[1964] Série animalière` |
| Enutrof | `[1965] La fête de la chocopépite` |
| Sram | `[1966] Crime et châtiment` |
| Xélor | `[1967] Tarot, t'es très fort` |
| Écaflip | `[1968] Au petit malheur la chance` |
| Eniripsa | `[1969] Piques de solution` |
| Iop | `[1970] Iop et hop` |
| Crâ | `[1971] C'est pour ta pomme` |
| Sadida | `[1972] C'est pourtant naturel` |
| Sacrieur | `[1973] Souffre-douleur` |
| Pandawa | `[1974] Trempette dans un verre d'eau` |
| Roublard | `[704] Braquage à la Roublard` |
| Zobal | `[716] Zobal Hibaba et les 40 Roublards` |
| Steamer | `[938] L'étrange créature de l'étang bleu` |
| Eliotrope | `[1615] Un rayon de soleil` |
| Huppermage | `[1677] Les paroles s'envolent, les aigris restent` (niv. **12**) |
| Ouginak | `[1841] Une vie de milichien` |
| Forgelance | `[2470] La routine anodine du chevalier citadin` |

⚠️ Les 100-guides écrivent `Classe=panda` (minuscule) quand le RSA écrit `Classe=Panda` ⇒ toute
comparaison de classe doit être **normalisée** (déjà le cas dans `resolveRushRoute`).

### 4.2 Les 30 quêtes d'Ordre et leur palier (dérivé par position)

| Ordre | 20 | 40 | 60 | 80 | 100 |
|---|---|---|---|---|---|
| Cœur Vaillant | 433 | 109 | 120 | 421 | 1916 |
| Œil Attentif | 435 | 110 | 122 | 425 | 1918 |
| Esprit Salvateur | 434 | 111 | 121 | 423 | 1917 |
| Cœur Saignant | 436 | 112 | 123 | 422 | 1919 |
| Œil Putride | 438 | 113 | 125 | 426 | 1921 |
| Esprit Malsain | 437 | 114 | 124 | 424 | 1920 |

**5 des 30 exigent d'autres joueurs** (mesuré, type `needPlayer`) : `1916`, `1917`, `1918`, `1919`,
`1921` — les paliers **80/100** se jouent **en guilde** (« un membre de chaque ordre », « 2 joueurs
pour réunir tous les ordres »). Ce n'est pas du solo.

### 4.3 Prérequis : le piège `1960`

Les deux camps partagent **11 lignes** de prérequis :
`1958` → `1959` → `2009` (Conseil de classe) → **[quête de classe]** → `1960` → `1962` → `2149` →
`827` → `703` → `1858` → `1859`.

⚠️ `1960` « Ça sent le gaz » porte **19 prérequis = les 19 quêtes de classe**. C'est un **OU**
implicite (la sienne), pas un ET. Importer ces liens tels quels bloquerait la quête à vie :
ils sont **écartés**, et c'est `classReq` + `resolveRushRoute` qui font le travail.



### 4.4 Concordance Tougli × Dofusyelle — la série Bonta

| Source | Quêtes | Détail |
|---|---:|---|
| Tougli `100-quetes-alignement-bontarien` | **100** | `[55] Tarche` → `[1903] L'exorciste` |
| Tougli `100-quetes-alignement-brakmarien` | **102** | `[375] Cliquetis fou` → `[1904] La danse macabre` |
| Dofusyelle (7 étapes « Alignement Bonta ») | **99** | `[55] Tarche` → `[1901] Fée d'hiver` |

**Mesure position par position : `0` différence sur 99.** Dofusyelle est un **préfixe exact** de
Tougli ; il lui manque le **100ᵉ** (`L'exorciste`). Le doublon « Entrainement avec Tarche » de
l'étape 3 est une coquille (même quête que la #2).

⇒ **Tougli est la référence des listes**, **Dofusyelle la référence de la trame**. On empile,
on ne fusionne pas. L'écart **100 / 102** vient des quêtes **Dofus Turquoise** (6 côté Bonta,
7 côté Brâkmar) : le « miroir par position » ne vaut **pas** pour le total de la série.

### 4.5 Ressources, donjons, succès — l'union mesurée

| Domaine | Dofusyelle | Tougli | Communs | Union |
|---|---:|---:|---:|---:|
| Ressources (id DofusDB) | **472** distincts (531 lignes) | **520** | **408** | **584** |
| Donjons (slug DPLN) | 83 | 99 | **67** | ≈ 115, dont **16 alias** à cartographier |
| Succès | **62** distincts (80 lignes) | 2 | 2 | **62** — Dofusyelle est la seule source |

Rappel : notre guide porte **391** ids de ressources ⇒ **V-D** doit viser **584**, pas « ~609 »
(ce chiffre additionnait des lignes, pas des ids distincts).

Les 16 alias de donjons (même donjon, slug différent) sont à trancher une fois pour toutes dans
une table de correspondance — ex. `caverne-de-kolosso` ↔ `caverne-du-koulosse`,
`repaire-du-skeunk` ↔ `antre-du-skeunk`, `caverne-de-cire-momore`, `antre-du-crocabulia`.

> ⚠️ **Mesure VPS du 17/11/2026** : `quests[].dungeonIds` = ids **DofusDB** (ex. `13` =
> Donjon des Bworks), `quests[].dungeonOurIds` = `Dungeon.id` **locaux** de la Trame. Le
> seed transporte les premiers (`dungeonDbIds`), jamais les seconds : l'import résout
> `Dungeon.dofusdbId` sur la base cible (bêta `0f3a052e`, 494 séquences).



### 4.6 Contraintes par quête — inventaire exhaustif (Tougli, 1 085 entrées)

| Type | n | Payload | Sens | Chez nous |
|---|---:|---|---|---|
| `combat` | 726 | `{type, payload[{count, monster}], detail}` | 5 modes : solo 380 · groupe 298 · tactique 18 · soloV 18 · groupeV 12 | tag `combat_*`, **sans composition** |
| `dungeon` | 168 | donjon + boss inline | donjon requis | ✅ `dungeonIds` |
| `bashMobs` | 81 | `[{monster}]` | **espèces** à tuer (pas une quantité) | ❌ |
| `needPlayer` | 38 | **texte libre** | effectif / rôles / dalles | tag `plusieurs_personnes`, sans structure |
| `job` | 37 | `{job, detail}` | métier + niveau **en texte** | ✅ tag `metier` |
| `url` | 9 | `{url, text}` | outil externe (simulateur) | ❌ |
| `hours` | 7 | **texte** | **2 natures mélangées** (voir ci-dessous) | ❌ / `contrainte_horaire` trop grossier |
| `dungeonChoice` | 7 | `{dungeons[], note}` | donjon **au choix selon le niveau** | ❌ |
| `note` | 4 | i18n | condition libre | ❌ |
| `songe` | 3 | texte | palier de Rêve | ✅ tag `songes` |
| `spell` | 3 | texte | sort requis | ✅ tag `sort` |
| `achievement` | 2 | succès | prérequis de succès | ❌ |

**`hours` — le point dur** : 4 **fenêtres** (« entre 20h00 et 8h00 », « >20h00 ») et 3 **attentes**
(« attendre 3 minutes », « attendre auprès d'un PNJ »). Un seul tag ne permet pas à l'overlay de dire
*« reviens à 20 h »* ou *« attends 3 min »* ⇒ champ à structurer (`kind: window | wait`, `from`, `to`, `minutes`).

**`needPlayer`** n'est pas normalisable (`3 x Alchimiste >80 + 3 x Paysan >40`, `4 joueurs pour des
dalles`, `12 classes ou 120 000 kamas`) : à afficher en **texte**, jamais à utiliser comme règle de blocage.

### 4.7 Structures non modélisées + pièges de données

| Structure | Occurrences | Sens | Impact |
|---|---:|---|---|
| `group` | **16** | quêtes **parallèles simultanées** (2 à 6) | l'ordre intra-groupe n'a pas de sens |
| `take_quests` | 74 nœuds, **53 vides** → **49 quêtes** | **prendre à l'avance** (anti-blocage) | aucun équivalent chez nous |
| `choice` | 11 | 1 classe (19 branches) + 8 alignement/ordre | route couverte à 2/3 |
| `title` | 35 | chapitres | `chapter` |
| `note` | 10 | avertissement éditorial | `tips` |

**9 pièges mesurés** (à ne jamais « réparer » silencieusement à l'import) :

1. **93 / 530** fiches ont `objectives: []` alors que `verified: true` — le drapeau ne prouve rien.
2. **9** compositions de combat vides ; **38 / 726** seulement ont un `detail` non vide.
3. **162** quêtes multi-combats (jusqu'à **14**) : ne jamais fusionner.
4. Deux combats **solo du même nom** avec des ids différents (`Mercenaire d'Astrub` 5295 / 5294).
5. **7** liens de prérequis non résolus (`1988`, `272`, `274`, `626`, `710`, `711`).
6. **Kamas = id `10000000001`** (> Int32) : pseudo-ressource, **250 049 unités** demandées, jusqu'à 35 000 par quête.
7. **520** ids d'objets inline vs **384** au catalogue (158 communs) ; union **584** avec Dofusyelle.
8. `allQuestIds` (429) ≠ arbre (529) ; `1845` a une fiche **sans nœud** ; `1962` est en **double**.
9. Casses incohérentes : `panda`, « Espion Silencieux ».

## 5. La Checklist Pré-Rush (Les 21 Piliers Dofusyelle)

1. **Métiers :** Monter les métiers de récolte de base (Pêcheur, Paysan, Mineur, Alchimiste).
2. **Mariage :** Se marier en jeu pour bénéficier du bouton TP immédiat vers son binôme de rush.
3. **Stuffs & Consommables :** Prévoir stuff combat + pods + prospection/initiative.
4. **Parchottage & Sorts :** 100 stats de base + sorts communs débloqués (Flammèche, Libération, Cawotte).
5. **Portails Dimensionnels :** Pré-chasser ou localiser les portails Enutrosor, Srambad, Xélorium.
6. **Consommables de Rush :** Dragobons, Shigekax, potions de cité, potions de rappel, soins.
7. **Tablettes de Totankama :** Achetées ou pré-drop pour le Pourpre.
8. **Cartes des Bandits de Cania :** Les 3 cartes pré-assemblées ou achetées (Émeraude).
9. **Captures de Boss Émeraude :** Âmes de boss prêtes pour l'étape Émeraude.
10. **Achat des 531 Ressources :** Achat groupé en HDV grâce au tableau de ressources.
11. **Clefs de donjons :** Achat x2 pour tous les donjons de la route (et x4 pour les donjons à répétition).
12. **Pierres d'âmes pour Ocre :** Boss et archimonstres pré-capturés pour valider instantanément Krala.
13. **Brandades de Morue :** Consommable pour ajuster l'initiative sur les combats tactiques.
14. **Merkator :** Sauvegarder ou préparer l'accès Sufokia profonde.
15. **Dalles Henual :** Ouvrir la porte d'Henual à l'avance pour éviter de bloquer 4 joueurs sur les dalles.
16. **Monture / Familier :** DD équipée pour l'autotravel sans fatigue d'énergie.
17. **Saves de Donjons (40) :** Prendre les checkpoints avant les boss pour les donjons non-séquentiels.
18. **Barres de raccourcis :** Bind des potions, Zaaps favoris et sets d'équipement.

---

## 6. Prochaines Étapes d'Implémentation dans SigilOS

1. **Génération du jeu de données JSON unifié** : Combiner `steps`, `quetes`, `coords`, `dungeons`, `tips` et branches dans `prisma/seed-data/dofus-quests/rush-sylvestre-unified.json`.
2. **Injecter dans la base via le module God** (`src/app/god/rush-sylvestre/`).
3. **Mise à jour de l'Overlay** : Intégrer les filtres d'Alignement / Ordre et les indicateurs visuels de Stop Boss et d'horaires.
