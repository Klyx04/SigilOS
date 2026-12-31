# Skull King × Dofus SigilOS — étude complète et plan d'implémentation

> **Statut** : étude + plan, **aucun code livré** dans ce lot (branche `docs/skull-king-etude`, aucun
> changement de `prisma/schema.prisma`). Les lots ci-dessous sont des PR séparées à ouvrir depuis `dev`.
> **Périmètre** : nouveau mini-jeu de guilde « Skull King à la sauce Dofus SigilOS » + volet transversal
> d'harmonisation UI des 4 mini-jeux (Guesser interne/public, Bomb, Atelier, Skull King) et tutoriel
> immersif réutilisable.
> **Sources** : voir §8. Les PDF officiels n'ont pas pu être parsés directement par l'outil de fetch
> (binaires) ; leur contenu a été recoupé via la transcription RulesPal du rulebook 2024, la FAQ éditeur,
> le rulebook d'extension, BoardGameArena, BoardGameGeek et plusieurs critiques/retails. Chaque point
> contesté est signalé comme tel et une décision est proposée (§1.10, §7).

---

## 0. Synthèse exécutive

- **Ce qu'on construit** : un jeu de plis à mise (« trick-taking à contrat exact ») **2 à 9 joueurs**,
  partie en **10 manches**, au moteur **100 % déterministe et autoritaire serveur**, avec :
  - les **règles de base modernes** (édition 2021/2024 : 4 couleurs de 1 à 14, 70 cartes jouables),
  - les **cartes avancées optionnelles** (Kraken, Baleine blanche, 2 Butin, 5 pouvoirs de pirates : 74),
  - l'**Extension Pack 2025** optionnelle (19 cartes : 7/8/0-14, 15 joker, Mary Thorne, Second, Raie
    tachetée, Supplice de la planche, Casier de Davy Jones, Dernière salve : 93),
  - les **deux scores officiels** (Skull King classique par défaut, Rascal optionnel + Grapeshot/Cannonball),
  - le **mode 2 joueurs officiel** (fantôme de Barbe-Grise), les **4 largeurs** 390/768/1024/1440,
    FR/EN, clavier/aria, `prefers-reduced-motion`, `data-quality="low"`.
- **Thème** : « **Le Roi des Crânes — Skull King à la sauce SigilOS** » (nom de travail), habillage
  Dofus/Gouache Wakfu **original** (aucun artwork Ankama généré/copié), cartes fabriquées **au build**
  par templates SVG peints + rendu Playwright/Sharp, **zéro image IA**, zéro texte dans l'image.
- **UI** : recommandation **hybride** — **DOM/React + Motion (déjà présent, WAAPI)** pour tout le
  fonctionnel (main, HUD, lobby, modales, tutoriel, accessibilité) + **couche PixiJS v8 WebGL2 chargée
  paresseusement** pour la table/les cartes/les particules en qualité haute, avec **repli intégral
  DOM/Motion** (reduced-motion, mobile bas de gamme, pas de WebGL2, `data-quality="low"`). WebGPU reste
  expérimental chez PixiJS et n'est pas retenu en prod.
- **Serveur** : manager Socket.IO dans le process `ws` existant, salle par guilde, identité
  `resolveGameIdentity`, Zod strict, rate limit Redis fail-closed, `MiniGameStatus("skullking")`,
  mélange `crypto.randomInt`, **vue filtrée par joueur** (aucune main adverse ni pioche envoyée),
  version de partie + `actionId` idempotent, timers dérivés de `endsAt`, reprise après crash par
  snapshot Prisma, persistance additive (match, résultats, ladder, scores) et **classement public
  séparé** plus tard (façon Sigil-Guesser invité).
- **Volet transversal demandé** : socle commun mini-jeux (`MiniGameShell`, `MiniGameHud`, dialog,
  lobby, Panthéon, audio, timer) + `MiniGameTutorial` immersif réutilisable (étapes scénarisées,
  clavier/aria, reduced-motion, réouverture, mémorisation par joueur) + contenus pour **les 4 jeux**,
  avec un lot d'harmonisation UI dédié (§4).
- **Livraison** : 9 lots/PR après ce document (Harmonisation UI → Moteur → Extensions → Cartes HD →
  Serveur → Persistance → Frontend → Variantes SigilOS → Bêta/charge), puis portabilité publique.

---

## 1. Règles officielles exhaustives (état de l'art sourcé)

### 1.1 Éditions, boîtes et extensions existantes

| Produit / édition | Année | Statut | Contenu clé | Sources |
|---|---:|---|---|---|
| **Skull King** (1re édition, Schmidt Spiele / Grandpa Beck's) | 2013 | Remplacée | **66 cartes** : 4 couleurs × 1-13 (52), 5 Pirates, 5 Fuites/Évasions, 1 Tigresse (« Scary Mary »), 1 Skull King, 2 Sirènes ; pas de 14 | [S9], [S13], [S3] |
| **Skull King: Legendary Expansion** (Grandpa Beck's) | 2018 | Remplacée / intégrée | Rafraîchissement complet ; nombres **1-14** ; bonus des 14 ; 2 Butin, 1 Kraken, pouvoirs des 5 pirates ; Mermaids/Sirènes dans l'extension ; 2-6 joueurs | [S15], [S16], [S13] |
| **Grandpa Beck's Skull King** (éd. anglaise 2020, code 3061) | 2020 | Remplacée | Boîte « original + Legendary Expansion » : 110 cartes au total dont 74 jouables (70 base + 4 avancées) + aides/mises/remplacements | [S13] |
| **Skull King** (éd. 2021, code GPB-3056) | 2021 | Remplacée par la 2024 | Ajoute la **Baleine blanche**, le **mode 2 joueurs** (fantôme de Barbe-Grise), **jusqu'à 8 joueurs**, **score Rascal** + Grapeshot/Cannonball, bonus de capture révisés (Sirène→Skull King **40** au lieu de 50, ordre indifférent), nouveau carnet | [S13], [S14] |
| **Skull King** (rulebook 2024, éditions localisées Ravensburger 2024, VF 2026) | 2024-2026 | **Règles de référence actuelles** | 70 cartes de base + 4 avancées = 74 ; règles FR officielles : « Perroquet » (vert), « Carte au trésor » (violet), « Coffre » (jaune), « Drapeau pirate » (noir, atout), 5 Pirate, 1 Tigresse, 1 Skull King, 2 Sirène, 5 Fuite, 2 Butin, 1 Kraken, 1 Baleine blanche | [S1], [S2], [S3], [S13] |
| **Skull King: Expansion Pack** | 2025 | **Extension officielle active** | **19 cartes jouables** : 12 cartes couleur (1× 7, 8 et 0/14 par couleur), 1× 15 joker, 1× Mary Thorne, 1× Dernière salve, 1× Second (First Mate Con), 1× Raie tachetée, 1× Casier de Davy Jones, 1× Supplice de la planche + 3 cartes règles + 4 vierges. Compatible uniquement avec les boîtes incluant la Baleine blanche. Jusqu'à **9 joueurs** sur 10 manches complètes | [S4], [S5], [S7], [S8], [S13], [S19] |
| **« Skull King: The Legend of the Kraken »** | — | **N'existe pas** | Aucun produit officiel de ce nom trouvé chez l'éditeur, sur BGG ni dans les listes de versions. Le Kraken est une **carte** (règles avancées / Legendary), pas une extension autonome. Ne pas l'inventer dans le produit | [S1], [S4], [S13] |

Notes d'édition :
- Les couleurs ont changé entre la 1re édition (rouge/bleu/jaune selon les sources secondaires) et la
  version moderne (vert/violet/jaune/noir) ; **notre référence est la version 2021/2024** [S2], [S14].
- BoardGameArena propose Skull King **3-8 joueurs** (pas de 2 joueurs), options cartes avancées et
  pouvoirs de pirates ; l'extension 2025 y est en **alpha « Friendly Mode »** depuis le 10-11/12/2026
  [S10], [S11], [S12].
- La VF du rulebook 2026 traduit les noms : **Fuite** (Escape), **Butin** (Loot), **Baleine blanche**,
  **Dernière salve**, **Second**, **Raie tachetée**, **Casier de Davy Jones**, **Supplice de la
  planche**, **15 joker** [S2], [S19].

### 1.2 Composition exacte du deck

#### Deck de base moderne — **70 cartes jouables**

| Famille | Détail | Quantité |
|---|---|---:|
| Cartes Couleur — Perroquet (vert) | 1 à 14 | 14 |
| Cartes Couleur — Coffre (jaune) | 1 à 14 | 14 |
| Cartes Couleur — Carte au trésor (violet) | 1 à 14 | 14 |
| Cartes Couleur — Drapeau pirate (noir, **atout**) | 1 à 14 | 14 |
| **Sous-total Couleur** | 4 × 14 | **56** |
| Pirates | 5 cartes nommées (voir §1.7) | 5 |
| Tigresse | 1 | 1 |
| Skull King | 1 | 1 |
| Sirènes | Sirena / Alyra | 2 |
| Fuites (Escape) | 5 | 5 |
| **Sous-total spécial** | | **14** |
| **Total base** | | **70** |

#### Cartes avancées optionnelles (« Ye Be Warned! ») — **+4 = 74**

| Carte | Quantité | Rôle |
|---|---:|---|
| Butin (Loot) | 2 | Fuite spéciale + alliance de score |
| Kraken | 1 | Détruit le pli |
| Baleine blanche (White Whale) | 1 | Annule les spéciales, plus haute valeur numérique gagne |

#### Extension Pack 2025 — **+19 = 93 cartes jouables**

| Carte | Quantité | Précisions |
|---|---:|---|
| 7 supplémentaires | 4 (1 par couleur) | +5 pts pour l'8, **−5 pts** pour le 7 si mise réussie |
| 8 supplémentaires | 4 (1 par couleur) | idem ; égalité de rang → **première jouée** gagne |
| 0/14 | 4 (1 par couleur) | déclaré **0 ou 14** à la pose ; pas de bonus de 14 ; non utilisé à 2 joueurs |
| 15 joker (Wild 15) | 1 | couleur jaune/violet/vert au choix (jamais noir), valeur 15 ; non utilisé à 2 joueurs |
| Mary Thorne | 1 | Pirate normal + pouvoir (carte forcée au tour suivant) |
| Second (First Mate Con) | 1 | Bat tous les Pirates, perd contre Sirènes et Skull King ; copie les pouvoirs des Pirates capturés |
| Raie tachetée (Spotted Stingray) | 1 | Créature marine : plus **petite** carte numérique gagne |
| Supplice de la planche (Walk the Plank) | 1 | Retire un Pirate standard du pli ; ne gagne jamais |
| Casier de Davy Jones (Davy Jones' Locker) | 1 | Détruit toutes les Créatures marines du pli ; ne gagne jamais |
| Dernière salve (The Last Volley) | 1 | Joue une 2e carte après tous ; saute le dernier pli de la manche |

Total avec tout : **74 + 19 = 93 cartes jouables** (hors 4 cartes vierges et aides). [S2], [S3], [S7], [S8]

### 1.3 Mise en place, distribution et manches

1. **Cartes à retirer pour une partie de base** : les 4 vierges, les 2 Butin, le Kraken et la Baleine
   blanche (soit 8 cartes) ; les aides/mises sont séparées. Avec les règles avancées, on ajoute au
   choix les cartes avancées ; l'Extension Pack s'ajoute par sous-ensembles (les 7/8/0-14/15 joker/
   Mary Thorne sont la base de l'extension, les autres sont un menu). [S1], [S8]
2. **10 manches**. Manche `r` : distribuer `r` cartes à chaque joueur (1 en manche 1, …, 10 en manche
   10), **le reste du paquet face cachée** (non distribué). [S1], [S3]
3. **Mélanger tout le deck avant chaque manche**, cartes jouées incluses ; les cartes non distribuées
   restent hors jeu pour la manche. [S1], [S3]
4. **Cas 7/8/9/+ joueurs** : « répéter le plus grand nombre de cartes permettant d'en distribuer
   autant à tout le monde » sur les dernières manches. Formule recommandée :
   `cartes(r) = min(r, floor(tailleDeckJouable / nbJoueurs))`.
   - 7 joueurs, deck 70 : 10 cartes partout (70 = 7×10).
   - 8 joueurs, deck 70 : 8 cartes aux manches 9 et 10 (8×8 = 64 ≤ 70).
   - 8 joueurs, deck 74 avancé : `floor(74/8) = 9` → 9 cartes aux manches 9 et 10 possibles (le
     rulebook dit « 8 » pour la boîte de base 70 ; à trancher en §7).
   - 9 joueurs + Extension Pack (93) : 9×10 = 90 ≤ 93 → **10 manches complètes**.
   - Au-delà, plafonner la taille de main selon la formule ; notre salle plafonne à **9 joueurs**. [S7], [S8]
5. **Premier donneur** : non spécifié par le rulebook ; le joueur à gauche du donneur entame le
   premier pli, puis le donneur tourne à gauche à chaque manche. Pour le numérique : donneur = siège
   aléatoire (RNG serveur) ou hôte, puis rotation ; le premier entameur est `(donneur + 1) mod n`. [S3], [S7]
6. **Variantes officielles de longueur** (dans le rulebook, hors ladder par défaut) : Even Keeled (2
   manches chacune de 2,4,6,8,10), Skip to the Brawl (6-10), Swift-n-Salty (5×5), Broadside Barrage
   (10×10), Whirlpool (9,7,5,3,1 ×2), Past Your Bedtime (1 seule manche). [S3], [S7]

### 1.4 Mise (contrat)

- Après la distribution, chaque joueur **mise simultanément** le nombre exact de plis qu'il pense
  remporter, de **0 à `cartes(r)`** (poing fermé = 0 ; au-delà de 5 annoncé à voix haute en présentiel).
- Les mises sont **révélées ensemble** ; dans notre jeu : phase `BIDDING` avec **timer**, choix secret
  côté client, révélation simultanée serveur. Une mise peut être 0, plusieurs joueurs peuvent miser
  le même nombre ; aucune contrainte de somme. [S1], [S3]
- La mise est un **contrat exact** : ni en dessous, ni au-dessus (sauf pouvoir de Harry le Géant ou
  cartes d'extension). [S1], [S3]

### 1.5 Déroulement d'un pli, couleur demandée et atout

1. Le joueur désigné **entame** en jouant une carte face visible ; puis on tourne dans le sens des
   aiguilles d'une montre (ordre des sièges). [S1]
2. **Couleur demandée** :
   - Si l'entame est une **carte numérotée** (couleur standard ou noire), la couleur est demandée. Un
     joueur qui possède au moins une carte numérotée de cette couleur **doit en jouer une** s'il joue
     une carte numérotée. Il peut toujours jouer une **carte spéciale** (non numérotée) à la place.
   - S'il n'a pas la couleur demandée, il peut jouer **n'importe quelle carte** (autre couleur, atout
     noir, carte spéciale). [S1], [S3], [S10]
   - Le **noir (Drapeau pirate)** est l'**atout** : une carte noire bat toute carte couleur standard,
     quelle que soit sa valeur ; entre deux noires, la plus haute gagne. [S1], [S3]
   - Les cartes **spéciales** n'ont pas de couleur et se jouent à tout moment, même avec la couleur
     demandée en main. [S1], [S3]
3. **Entame spéciale** :
   - **Fuite / Tigresse jouée comme Fuite / Butin** : la couleur n'est pas fixée par ces cartes ; le
     **joueur suivant** fixe la couleur en jouant une carte numérotée (ou laisse passer si lui aussi
     joue une Fuite-like). S'il joue un personnage (Pirate, Sirène, Skull King, Tigresse-Pirate) :
     **zone grise** — voir §1.10 (décision proposée : aucun pli de couleur à suivre pour le reste du
     pli). [S3], [S9]
   - **Pirate / Sirène / Skull King / Tigresse-Pirate / Kraken / Baleine blanche** en entame : **aucune
     couleur à suivre**, chacun joue ce qu'il veut. [S3], [S9]
   - **Kraken / Baleine blanche joués en cours de pli après qu'une couleur est établie** : les joueurs
     suivants **doivent toujours suivre la couleur établie** s'ils possèdent cette couleur (ou jouer
     une spéciale). Confirmé par la FAQ éditeur pour la Baleine blanche ; même règle appliquée au
     Kraken (Captain's Log de l'édition Legendary). [S6], [S15]
   - **Supplice de la planche / Casier de Davy Jones / Dernière salve** en entame : la couleur est
     **déférée au joueur suivant** (règle d'extension, lecture confirmée par l'éditeur pour les
     Fuites) ; ce ne sont pas des Fuites. [S8], [S9]
   - **Raie tachetée** : se comporte comme la Baleine blanche (aucune couleur si entame). [S8]
4. **Résolution du pli** : chaque carte est évaluée ; voir §1.6 et §1.8. Le gagnant ramasse le pli
   (les cartes sont « capturées »), **entame le pli suivant**. [S1]
5. La manche s'arrête quand toutes les cartes distribuées ont été jouées ; on compte les points,
   puis le nouveau donneur (à gauche) mélange tout et distribue `r+1` cartes. [S1]

### 1.6 Hiérarchie des cartes et égalités

Ordre de force général (du plus faible au plus fort), hors effets Kraken/Baleine/Raie :

| Niveau | Cartes | Battu par |
|---|---|---|
| 0 | **Fuite** (Escape) — perd contre toute autre carte | tout |
| 0 | Tigresse déclarée **Fuite** | tout |
| 0 | Butin (joué comme Fuite) | tout |
| 1 | Numérotées 1-14 couleur non demandée | cartes de la couleur demandée, atout, spéciales |
| 2 | Numérotées couleur demandée (la plus haute gagne) | atout, spéciales |
| 3 | **Drapeau pirate (noir)** 1-14 (atout ; la plus haute gagne) | spéciales |
| 4 | **Pirate** (5 + Mary Thorne) — **premier Pirate joué** gagne entre Pirates | Skull King, Second, (Sirène ? non : Pirate bat Sirène) |
| 4 bis | **Sirène** (2) — bat les numérotées **et le Skull King** ; perd contre tous les Pirates (sauf Skull King) ; **première Sirène jouée** gagne entre Sirènes | Pirates, Second |
| 5 | **Second (First Mate Con)** — bat tous les Pirates ; perd contre Sirènes et Skull King | Sirènes, Skull King |
| 6 | **Skull King** — bat toutes les numérotées, tous les Pirates (y compris Tigresse-Pirate et Mary Thorne) et le Second | Sirènes |
| 6 bis | **Sirène** bat Skull King ; **Pirate** bat Sirène ; **Skull King** bat Pirate | cycle |

Règles d'égalité et de cycle :
- **Pirate > Sirène > Skull King > Pirate** : cycle. Si **Pirate + Sirène + Skull King** sont dans le
  même pli, **la Sirène gagne toujours**, quel que soit l'ordre ; seul le bonus « Sirène capture
  Skull King » (+40) est marqué (le Skull King ne capture pas le Pirate, le Pirate ne capture pas la
  Sirène). [S3], [S9]
- Deux **Pirates** : le **premier joué** gagne. Deux **Sirènes** : la **première** gagne. Deux cartes
  de même rang couleur (ex. deux 7 ou deux 8 de l'extension) : la **première jouée** gagne. [S1], [S8]
- **Tigresse** : au moment de la jouer, son joueur **déclare** « Pirate » ou « Fuite » ; elle prend
  toutes les caractéristiques du rôle choisi (y compris pour le bonus de capture du Skull King : +30
  si jouée Pirate, rien si jouée Fuite). [S1], [S9]
- Toutes les **cartes spéciales** peuvent être jouées même si l'on possède la couleur demandée. [S1]
- **Échappée de couleur** : une carte d'une autre couleur que la couleur demandée (non-atout) perd,
  même si sa valeur est supérieure. [S1]

### 1.7 Cartes spéciales, avancées et Extension Pack — règles détaillées

#### Base (70) et avancées (74)

| Carte | Règle complète | Points / interactions |
|---|---|---|
| **Fuite** (×5) | Perd contre toute autre carte. Si **toutes** les cartes du pli sont des Fuites / Tigresse-Fuite / Butin, la **première jouée** gagne le pli. [S1] | —
| **Tigresse** (×1) | Déclare Pirate ou Fuite à la pose. [S1] | Capturée par Skull King : +30 seulement si Pirate [S9] |
| **Pirate** (×5) | Bat toutes les numérotées (atout inclus) ; premier Pirate gagne entre Pirates. Les 5 pirates ont des **pouvoirs avancés** optionnels (§ pouvoirs). [S1], [S3] | Capture chaque Sirène : **+20** [S3] |
| **Skull King** (×1) | Bat numérotées et Pirates ; seule la Sirène le bat. En présence de Pirate + Sirène + Skull King, la Sirène gagne. [S1], [S3] | Capture chaque Pirate : **+30** ; capture le Second : +30 [S3], [S8] |
| **Sirène** (×2) | Bat numérotées et Skull King ; perd contre tous les Pirates ; première Sirène gagne. [S1] | Capture le Skull King : **+40** (2021/2024 ; **50** dans Legendary 2018 [S15]) ; capture le Second : +30 [S8] |
| **Kraken** (×1) | **Détruit le pli entier** : personne ne gagne, cartes mises de côté. Le **joueur qui aurait gagné le pli sans le Kraken** entame le suivant. Si le Kraken est entamé, aucune couleur ; s'il est joué après une couleur établie, les suivants suivent cette couleur. [S3], [S6], [S9] | Aucun point de pli |
| **Baleine blanche** (×1) | Les **cartes spéciales** du pli sont détruites (ne peuvent pas gagner) ; les **numérotées** perdent leur couleur : la **plus haute valeur numérique** gagne, **première jouée** en cas d'égalité. Si **uniquement des spéciales** ont été jouées, le pli est **écarté** et **le joueur de la Baleine blanche entame le suivant**. Entamée : aucune couleur à suivre ; jouée en cours de pli après couleur établie : les suivants **suivent la couleur** s'ils l'ont (FAQ éditeur). [S3], [S6], [S9] | Spéciales détruites ne rapportent rien |
| **Kraken + Baleine blanche** | **La seconde jouée gagne le duel** ; la première agit comme une Fuite. Si la **Baleine** est seconde : règle Baleine. Si le **Kraken** est second : pli détruit ; **le joueur qui aurait gagné si aucun des deux n'avait été joué** entame le suivant (exemple FAQ : jaune 12, noir 3, Baleine, Kraken → le noir 3 entame). [S6], [S9] | — |
| **Pouvoirs des Pirates** (option ; 5 cartes) | Débloqué **uniquement si vous jouez ce Pirate ET gagnez le pli avec** (pas si vous le capturez). Usage **immédiat** après le pli, non conservé pour la manche suivante. **Seul Harry** peut être utilisé après le dernier pli d'une manche (l'ancienne lecture « Harry + Rascal » est supplantée). [S3], [S9] | Voir ci-dessous |
| **Rosie D'Laney** | Choisit **n'importe quel joueur** (soi inclus) pour entamer le pli suivant. Interdit au dernier pli (pas de suivant). [S3], [S10] | — |
| **Bendt the Bandit** | Pioche **2 cartes** dans le paquet non distribué et **défausse 2 cartes** face cachée (peut inclure les tirées). Interdit au dernier pli. [S3], [S10] | Main nette inchangée (2 pour 2) |
| **Rascal of Roatan** | Parie **0, 10 ou 20 points** ; gagne si la mise est exacte, perd sinon. Interdit au dernier pli d'après la FAQ 2024/BGA (l'ancien texte Legendary permettait aussi le dernier pli). [S3], [S9], [S10] | ±10/20 pts annexes |
| **Juanita Jade** | Regarde **en privé** les cartes non distribuées de la manche (pour savoir ce qui n'est pas en jeu). Interdit au dernier pli (sans intérêt / BGA). [S3], [S10] | Information privée |
| **Harry the Giant** | Modifie sa **mise de ±1** (ou ne change rien) ; **utilisable après le dernier pli** d'une manche. [S3], [S9] | Change le score de la manche |
| **Butin** (×2) | Se joue comme une **Fuite**. Le joueur qui joue le Butin et celui qui **capture** le pli forment une **alliance** : si **les deux** réussissent leur mise, chacun reçoit **+20** ; sinon rien. Si le Butin est **entamé** et que tous les autres jouent des Fuites, le joueur du Butin gagne le pli, **aucune alliance n'est formée et aucun bonus** n'est versé. [S3], [S6], [S9] | 2 Butin dans le même pli : chaque Butin est une alliance distincte ; le gagnant peut toucher +20 par Butin si chaque joueur concerné a réussi sa mise [S9] |

#### Extension Pack 2025 — détails

| Carte | Règle complète | Points / notes |
|---|---|---|
| **7 / 8 supplémentaires** (×4 chaque) | Cartes couleur normales. Égalité de rang le plus haut : **première jouée** gagne. [S8] | Capturer un **8** : **+5** par 8 ; capturer un **7** : **−5** par 7, uniquement si la mise est réussie [S8] |
| **0/14** (×4) | À la pose, déclarer **0 ou 14**. Ne rapporte **aucun bonus de 14**. Si plusieurs 14 sont à égalité, le premier joué gagne. **Interdit à 2 joueurs.** [S8] | Statut de la valeur 0 : voir §1.10 |
| **15 joker** (Wild 15, ×1) | Carte couleur joker : représente **jaune, violet ou vert** (jamais noir). Si une couleur standard est demandée, joue comme cette couleur avec la **valeur 15**. S'il n'y a pas encore de couleur demandée, le joueur choisit jaune/violet/vert à la pose. Si le **noir** est demandé, il perd contre l'atout (aucune déclaration). Avec la Baleine blanche, il reste la plus haute valeur (15) et gagne. **Interdit à 2 joueurs.** [S8] | Suivi de couleur du 15 joker : §1.10 |
| **Mary Thorne** (×1) | Pirate normal (perd contre Skull King, bat les Sirènes). **Pouvoir** (si elle remporte un pli) : choisir **une carte au hasard** dans la main de **n'importe quel joueur** (soi inclus), sans la regarder ; ce joueur devra la **jouer au pli suivant**, quelles que soient la couleur demandée et les autres effets. [S7], [S8] | Carte forcée = contrainte de jeu |
| **Second — First Mate Con** (×1) | Bat **tous les Pirates** ; perd contre Sirènes et Skull King. Quand il remporte un pli, son joueur **peut utiliser les pouvoirs de tous les Pirates qu'il a capturés**, dans l'ordre de son choix. Ne gagne **aucun bonus** pour avoir capturé des Pirates. Si le **Skull King ou une Sirène** le capture, ils gagnent **+30**. [S8], [S9] | Ne copie pas la Tigresse (pas de pouvoir) [S9] |
| **Supplice de la planche — Walk the Plank** (×1) | Ne gagne **jamais** le pli. Quand elle est jouée, son joueur **doit retirer un Pirate standard** présent dans le pli (s'il y en a) ; s'il y en a plusieurs, il choisit lequel. Si le Skull King gagne un pli où un Pirate a été retiré, **aucun bonus** n'est gagné pour ce Pirate. En entame, la couleur est déférée au suivant ; ce n'est pas une Fuite. [S8], [S9] | Retire Pirate standard (Mary Thorne incluse ? à trancher : un « Pirate standard » = carte Pirate hors Skull King/Second/Tigresse [S9]) |
| **Raie tachetée — Spotted Stingray** (×1) | Comme la Baleine blanche, mais **la plus petite carte numérique gagne** le pli ; égalité → **première jouée**. Les Pirates/Sirènes/Skull King comptent comme des Fuites (ne peuvent pas gagner). Créature marine. En entame : aucune couleur. Plusieurs Créatures marines dans le pli : **la dernière jouée** détermine l'action. [S8], [S9] | Voir §1.10 pour le suivi de couleur en cours de pli |
| **Casier de Davy Jones — Davy Jones' Locker** (×1) | Ne gagne **jamais**. Détruit **toutes les Créatures marines** du pli (Kraken, Baleine blanche, Raie tachetée), **quel que soit l'ordre** ; les Créatures et Davy Jones sont retirés en fin de pli, puis la **plus haute carte restante** gagne le pli dans l'ordre joué. **+20 par Créature marine capturée par Davy Jones**, quel que soit l'ordre. [S8], [S9] | Ne détruit que les Créatures marines ; les autres cartes marquent normalement [S9] |
| **Dernière salve — The Last Volley** (×1) | Ne gagne **jamais**. Quand elle est jouée, le joueur doit jouer **une carte supplémentaire après que tous les autres ont joué** ; la carte supplémentaire suit les règles de couleur habituelles. Le joueur **saute le dernier pli de la manche**, sauf s'il utilise Dernière salve **lors du dernier pli**. En entame, la couleur est déférée au suivant ; ce n'est pas une Fuite. [S8], [S9] | Le pli se résout avec la carte supplémentaire ; voir §1.10 |

**Créatures marines** = Kraken, Baleine blanche, Raie tachetée [S9].
**Pouvoirs des pirates** : les cartes de l'Extension Pack (Mary Thorne, Second) s'ajoutent aux 5
pirates de base ; le Second peut utiliser les pouvoirs de **tous** les pirates capturés (y compris
plusieurs, dans l'ordre choisi) [S9].

### 1.8 Algorithme de résolution d'un pli (référence pour le moteur)

L'ordre d'application ci-dessous est notre **interprétation de référence** ; les points non tranchés
par l'éditeur sont marqués « ⚠ décision ».

1. **Collecter les cartes** jouées dans l'ordre, avec leur siège et leurs déclarations
   (`Tigresse` Pirate/Fuite, `0/14` 0/14, `15 joker` couleur déclarée éventuelle, `Dernière salve`).
2. **Davy Jones' Locker** (s'il est présent) : retirer Davy Jones + **toutes les Créatures marines**
   du pli ; mémoriser les Créatures détruites pour le bonus (+20 chacune) ; ne pas appliquer les
   effets Kraken/Baleine/Raie. ⚠ Le bonus est attribué au joueur de Davy Jones si sa mise est
   réussie (même si le pli est ensuite écarté) — à confirmer (§7).
3. **Effet de Créature marine** (après retrait éventuel par Davy Jones) : s'il y a Kraken et/ou
   Baleine et/ou Raie, **seule la dernière jouée** applique son action :
   - **Kraken** : pli détruit, personne ne gagne ; le prochain entameur = **gagnant hypothétique**
     calculé sans le Kraken (et si Baleine + Kraken, sans les deux, selon la FAQ).
   - **Baleine blanche** : les spéciales sont détruites (Fuites effectives) ; les numérotées ne
     perdent pas leur couleur pour le classement : **plus haute valeur numérique** gagne, égalité →
     première jouée ; si aucune numérotée → pli écarté, **joueur de la Baleine** entame le suivant.
   - **Raie tachetée** : idem mais **plus petite valeur numérique** gagne, égalité → première jouée ;
     si aucune numérotée → pli écarté, ⚠ entameur = joueur de la Raie (lecture symétrique de la
     Baleine) ou gagnant normal ? proposé : joueur de la Raie.
4. **Supplice de la planche** : retirer le Pirate standard choisi par son joueur (s'il y en a), AVANT
   de déterminer le gagnant. ⚠ Le joueur de Supplice choisit à la résolution (prompt serveur) ; retirer
   un Pirate peut changer le gagnant. Les Tigresse-Pirate et Second ne sont pas des « Pirates
   standards » (décision §7).
5. **Dernière salve** : si elle est dans le pli, son joueur joue une **carte supplémentaire** après
   le tour normal de tous (en respectant la couleur demandée/établie et les restrictions) ; cette
   carte peut gagner le pli. ⚠ Le joueur saute le dernier pli de la manche sauf si Dernière salve
   jouée au dernier pli ; s'il ne reste qu'une carte en main (la Dernière salve) au dernier pli,
   il n'a pas de carte supplémentaire → le pli se résout avec la Dernière salve (qui ne gagne pas).
6. **Tigresse** : appliquer la déclaration (Pirate ou Fuite) avant le classement.
7. **Classement normal** (s'il n'y a pas d'effet Créature active) :
   - retirer les Fuites / Tigresse-Fuite / Butin du classement (elles ne gagnent que si tout le pli
     est Fuite-like → la première jouée gagne) ;
   - **Skull King** présent → gagne sauf si **Sirène** présente (la première Sirène jouée gagne) ;
   - sinon **Pirates** (dont Mary Thorne, Tigresse-Pirate, Second) : le Second bat les Pirates ; le
     Skull King les bat ; entre Pirates, premier joué ; **Pirate bat Sirène** ;
   - sinon **Sirènes** : bat toute numérotée, première Sirène si plusieurs ;
   - sinon **numérotées** : atout noir > couleur demandée > autres couleurs ; plus haute valeur dans
     la catégorie gagnante ; égalité → première jouée (7/8/14/0-14).
8. **Effets différés** : enregistrer le gagnant, les cartes capturées, les alliances Butin (si le
   joueur du Butin ≠ gagnant ; si Butin entamé et tous Fuites → pas d'alliance), bonus de capture,
   et les **pouvoirs de pirates** déclenchables (si le joueur a joué le pirate ET gagné le pli — sauf
   précisions Second). Le serveur ouvre une phase `ABILITY_PENDING` si un pouvoir nécessite un choix
   (voir §3.2).
9. **Prochain entameur** :
   - gagnant normal du pli ; ou
   - si pli détruit par Kraken : gagnant hypothétique sans Kraken (et sans Baleine si les deux) ;
   - si Baleine/Raie sans numérotée : joueur de la Créature (Baleine officiel ; Raie ⚠) ;
   - si Rosie a déclenché son pouvoir : joueur choisi par Rosie (priorité sur le gagnant) ;
   - si plus de pli dans la manche : fin de manche.
10. **Fin de manche** : calculer les scores (§1.9), appliquer les pouvoirs qui modifient la mise
    (Harry) avant le calcul, appliquer les paris (Rascal), les alliances (Butin), puis passer à la
    manche suivante ou `GAME_END` après la manche 10.

### 1.9 Scores — formules exactes

#### A. Score classique « Skull King » (défaut)

Soit `m` = mise annoncée (éventuellement modifiée par Harry), `p` = plis remportés, `c` = cartes
distribuées ce tour, `d = |m − p|`.

| Cas | Points de base de la manche |
|---|---|
| `m ≥ 1` et `p = m` | **+20 × m** |
| `m ≥ 1` et `p ≠ m` | **−10 × d** (aucun point pour les plis remportés) |
| `m = 0` et `p = 0` | **+10 × c** |
| `m = 0` et `p ≥ 1` | **−10 × c** |

- **Bonus** : uniquement si la mise est **exactement** réussie (`p = m`) ; sinon **tous les bonus sont
  perdus** (pas de bonus partiel). [S1], [S3], [S9]
- **Bonus de cartes (à ajouter)** :

| Bonus | Points | Source / conditions |
|---|---:|---|
| 14 couleur standard (jaune, violet, vert) capturé | **+10** chacun | Dans les plis gagnés par le joueur, même si le 14 a été joué par un adversaire (ou par lui-même) [S3], [S9] |
| 14 noir (Drapeau pirate) capturé | **+20** | idem [S3] |
| Sirène capturée par un Pirate | **+20** chaque Sirène | Le gagnant du pli doit avoir gagné avec un Pirate (ou Tigresse-Pirate / Mary Thorne / Second ?) [S3] |
| Pirate capturé par le Skull King | **+30** chaque Pirate | Y compris Tigresse jouée Pirate ; ordre indifférent depuis 2021 [S3], [S9] |
| Skull King capturé par une Sirène | **+40** (2024 ; 50 en 2018) | Une seule fois par pli ; si Pirate + Skull King + Sirène, seule cette capture compte [S3], [S9] |
| Second capturé par Skull King ou Sirène | **+30** | Le Second ne rapporte pas de bonus quand il capture des Pirates [S8] |
| Butin : alliance | **+20** pour chaque membre (joueur du Butin ET gagnant) | Si **les deux** réussissent leur mise exacte ; sous Rascal aussi, exact requis [S3], [S6] |
| Extension : 8 capturé | **+5** chacun | Si mise réussie [S8] |
| Extension : 7 capturé | **−5** chacun | Si mise réussie [S8] |
| Extension : 0/14 | **0** bonus de 14 | Déclaré 0 ou 14 [S8] |
| Rascal of Roatan (pouvoir) | **±0, 10 ou 20** | Ajouté au score de la manche (ou au total) selon réussite de la mise ; même en cas de mise ratée de 1, le pari est perdu [S9], [S17] |

> Exemple officiel [S3] : Lawrence mène un 14 jaune, Charlotte joue un Pirate, Anne le Skull King,
> Morgan une Sirène. Morgan gagne le pli : +10 (14 jaune) + 40 (Sirène capture Skull King) ; le
> Skull King ne gagne rien (pas +30 pour le Pirate) ; si Morgan réussit sa mise, elle marque ces
> bonus, sinon elle ne marque rien.

#### B. Score Rascal (optionnel, 2021+)

Chaque joueur a le **même potentiel** : `10 × c` points de base par manche, quel que soit le nombre
misé. [S3], [S14]

| Précision de la mise | Points de base | Bonus |
|---|---|---|
| **Direct Hit** (`p = m`) | **100 %** de `10 × c` | **100 %** des bonus |
| **Glancing Blow** (`d = 1`) | **50 %** de `10 × c` (= 5 × c) | **50 %** des bonus |
| **Complete Miss** (`d ≥ 2`) | **0** | **0** |

- **Pas de points négatifs** en Rascal standard.
- Les bonus de cartes (14, captures, 7/8, Butin) suivent la même règle tout / moitié / rien.
- **Butin** : la FAQ éditeur précise que **les deux mises doivent être exactes** pour verser les
  +20, même sous Rascal (pas de demi-bonus d'alliance sur un Glancing Blow). [S6]
- **Variante Cannonball / Grapeshot** (option Rascal) : après la révélation des mises, chaque joueur
  choisit simultanément **Grapeshot** (main ouverte = Rascal standard) ou **Cannonball** (poing fermé) :
  - Grapeshot : 10/carte, moitié si écart de 1, 0 sinon ; bonus moitié/alloués selon écart.
  - Cannonball : **15 points par carte** si mise **exacte**, **0** si écart ≥ 1 (même de 1) ; bonus
    uniquement si mise exacte. [S3], [S14]
- Arrondi sur les bonus impairs (ex. 7 = −5 à moitié = −2,5) : non spécifié ; ⚠ décision proposée :
  arrondi commercial/nombre entier (`Math.round` ou `trunc` selon règle unique à tester). [S3]

#### C. Égalités et fin de partie

- Après la manche 10, le plus grand total gagne ; **égalité = victoire partagée** (BGA) ; le
  rulebook ne prévoit pas de départage officiel. Le rulebook mentionne une manche supplémentaire en
  cas d'égalité sans en préciser les cartes. ⚠ Décision SigilOS : égalité partagée par défaut,
  départage optionnel (plus de mises réussies, puis moins de plis d'écart, puis plus de bonus). [S10], [S7]
- Totaux **négatifs autorisés**. [S3]

### 1.10 Différences d'éditions, conventions et zones grises à trancher

| Sujet | Édition / source | Position officielle ou courante | Décision proposée SigilOS (par défaut) |
|---|---|---|---|
| Deck 1-13 vs 1-14 | 2013 vs 2018+ | 2013 : 66 cartes, 1-13, pas de bonus 14 ; 2018+ : 70/74 | **2024 (1-14, 70/74)** ; mode « Héritage 2013 » non prioritaire |
| Mermaids dans la base | Legendary 2018 vs 2021+ | 2018 : Sirènes dans l'extension ; 2021+ : dans la base | **Sirènes dans la base 70** |
| Sirène capture Skull King | Legendary 2018 vs 2021+ | 50 vs **40** | **40** (2024) ; option « 50 » pour nostalgie ? non |
| Ordre de capture | avant 2021 vs 2021+ | Avant : Pirates joués avant le Skull King seulement ; depuis : **ordre indifférent** | **Ordre indifférent** |
| Rascal of Roatan au dernier pli | Legendary 2018 vs FAQ 2024/BGA | Ancien : Harry + Rascal ; actuel : **Harry seul** | **Harry seul** ; Rascal interdit au dernier pli |
| Nb de joueurs | 2018 2-6 ; 2021 2-8 ; Extension 9 ; BGA 3-8 | 2 joueurs = fantôme ; BGA ne propose pas 2 joueurs | **2-9** (9 seulement avec Extension Pack complète) ; parties classées 3-9, 2 joueurs casual/entraînement |
| 7/8 joueurs manches 9-10 | Rulebook 2024 | « répéter le plus grand nombre égal » ; exemple courant 8 joueurs → 8 cartes | Formule `min(r, floor(deck/n))` avec deck **jouable** ; noter l'écart 8 vs 9 cartes si 74 cartes ; à confirmer |
| 2 joueurs : Butin / 0-14 / 15 joker / Supplice | Rulebook 2024 + Extension | Butin, 0/14, 15 joker, Supplice retirés à 2 joueurs | **Retirés** à 2 joueurs ; autres cartes de l'extension autorisées |
| 2 joueurs : Tigresse du fantôme | FAQ éditeur | **Fuite** | **Fuite** |
| 2 joueurs : le fantôme entame | Rulebook non précisé | Lecture communautaire : le joueur à sa gauche joue en second ; sinon le joueur qui a entamé la manche joue en second | Ordre : `[fantôme, dernier entameur de manche, autre humain]` ; à confirmer |
| Fuite entamée puis personnage | Rulebook muet | Forum partagé : le personnage ne fixe aucune couleur vs la première numérotée fixe | **Le personnage verrouille « aucune couleur à suivre »** pour le reste du pli |
| Couleur après Kraken/Baleine en cours de pli | FAQ éditeur (Baleine) / Captain's Log (Kraken) | Les suivants **suivent la couleur établie** | **Suivre la couleur établie** |
| Baleine seule avec spéciales | Rulebook 2024 / FAQ | Pli écarté, **joueur de la Baleine** entame (certains sites secondaires disent gagnant normal — écarter) | **Joueur de la Baleine** |
| Kraken + Baleine : qui entame si Kraken second | FAQ éditeur | Gagnant si **aucun des deux** n'avait été joué | **Gagnant sans les deux** |
| Butin entamé, tous Fuites | Rulebook 2024 vs ancien texte 2020 | 2024 : **aucune alliance, aucun bonus** ; ancien PDF : « +20 si mise réussie » | **Aucun bonus** (2024) |
| Butin + Baleine/Kraken | Non spécifié | Spéciales détruites / pli détruit | **Aucune alliance** si le Butin n'est pas capturé par un autre joueur du fait de l'effet |
| Deux Butin capturés par le même joueur | FAQ | Chaque alliance distincte ; +20 par Butin si les deux mises exactes | **Règle FAQ** |
| 7/8/0-14 : égalités | Extension | Première jouée gagne ; noir 0-14 plus tardif bat une autre couleur | **Première jouée**, atout tranche entre couleurs |
| 0/14 déclaré 0 | Extension + FAQ | Déclaré 0 reste une carte « haute » non-Fuite ; premier 0/14 gagne ; noir plus tardif trumpe | **Valeur 0** (bat les Fuites, perd contre 1-14 et spéciales) ; à confirmer |
| 15 joker : suivi de couleur | Extension + forum | Divergence aide de jeu (« doit suivre ») vs réponse éditeur (« joker en main, peut jouer autre chose ») | **Doit suivre la couleur standard demandée s'il la possède** (aide de jeu) ; option libre si le user préfère |
| Supplice : périmètre des Pirates | Extension + forum | « Pirate standard » : les 5 + Mary Thorne ; pas Skull King, pas Second ; Tigresse-Pirate incertaine | **Retire les 6 Pirates nommés (5 + Mary Thorne)**, pas Tigresse ni Second |
| Supplice joué sans Pirate présent | Extension | « s'il y en a » | **Autorisé**, aucun retrait |
| Raie en cours de pli : suivi de couleur | Forum (support relayé) | Suivre la couleur établie | **Suivre la couleur établie** (comme Baleine) |
| Raie seule avec spéciales | Extension | « comme Baleine » ; entameur non précisé | **Joueur de la Raie** entame |
| Second + Tigresse-Pirate | Forum | Pas de pouvoir à copier | **Pas de copie** |
| Davy Jones : bonus +20 | Extension / forum | +20 par Créature capturée, même si le pli est écarté (non tranché) | **Crédité au joueur de Davy Jones si sa mise est réussie**, même si pli écarté |
| Davy Jones + Baleine/Kraken | Extension | Davy détruit toutes les Créatures **quel que soit l'ordre** | **Davy prévaut**, effets Créatures neutralisés |
| Dernière salve : entame | Règles d'extension | Couleur déférée au suivant | **Déférée** |
| Dernière salve : dernière carte en main au dernier pli | Non spécifié | — | **Autorisée sans carte supplémentaire**, ne gagne pas |
| Mary Thorne : dernier pli / cible | Extension | Force une carte au « prochain pli » ; si dernier pli, pas de suivant | **Pouvoir sans effet au dernier pli** (ou report interdit) ; carte forcée jouée à son tour, **prioritaire sur la couleur et les effets** ; si le joueur forcé a aussi une contrainte Dernière salve, ⚠ ordre à documenter |
| Mise > 5, affichage | Rulebook | Annonce orale > 5 ; UI | **Curseur/grille 0..N**, pas de limite à 5 |
| Premier donneur, manche de départage | Rulebook muet | BGA : victoire partagée | **Victoire partagée**, donneur aléatoire serveur |
| Rascal : arrondi des demi-bonus | Rulebook muet | — | **`Math.round`** (ex. −2,5 → −2) ou `trunc` à trancher |
| BGA vs officiel | BGA doc | BGA 3-8 joueurs, options avancées + pouvoirs ; 2 joueurs absent ; extension en alpha déc. 2026 | Nos salles suivent le **rulebook 2024** + extension 2025 ; les options BGA sont des réglages de salle |

---

## 2. Adaptation « Le Roi des Crânes — Skull King à la sauce Dofus SigilOS »

### 2.1 Positionnement

- **Nom de travail** : « **Le Roi des Crânes** » (sous-titre « Skull King à la sauce SigilOS »), dans
  l'Arène des Sigils aux côtés de Sigil-Guesser, Sigil-Bomb et L'Atelier de Kerubim.
- **Promesse** : « le jeu de plis le plus riche de la guilde » — lecture des adversaires, mises
  exactes, retournements de situation (Kraken/Baleine/Butin), parties de 20-35 min, de 2 à 9 amis,
  zéro installation, 100 % jouable au clavier/tactile.
- **Règles de base = officielles 2024**, sans réécriture des mathématiques ; les ajouts SigilOS sont
  des **variantes explicitement opt-in** (§2.4), désactivées en ladder classé sauf preset validé.

### 2.2 Thématisation Dofus (noms et habillage, zéro artwork Ankama copié)

| Élément officiel | Nom SigilOS (FR) | Description / palette | Mécanique inchangée |
|---|---|---|---|
| Couleur verte (Perroquet) | **Plume d'Émeraude** (ou « Perroquet d'Émeraude ») | Vert Émeraude, icône plume/feuille peinte | Couleur standard 1-14 |
| Couleur jaune (Coffre) | **Coffre de Kamas** | Ocre/ambre, icône coffre ou kama | Couleur standard 1-14 |
| Couleur violette (Carte au trésor) | **Carte des Songes** | **Bleu Cauchemar** (le violet est interdit par la DA Gouache), icône lune/rose des vents | Couleur standard 1-14 |
| Couleur noire (Drapeau pirate, atout) | **Pavillon du Roi** (ou « Sève noire ») | Encre noire/plomb, icône crâne stylisé ou goutte de sève | Atout 1-14 |
| Pirates (5) | **Corsaires de la Guilde** : La Marmitaine (Rosie), Le Contrebandier (Bendt), Le Parieur (Rascal), L'Oracle (Juanita), Le Colosse (Harry) | 5 portraits originaux peints (silhouettes, pas de personnage Ankama) | Pouvoirs identiques |
| Tigresse | **La Panthère des Brumes** | Félin original, double glyphe Pirate/Fuite | Déclaration Pirate/Fuite |
| Skull King | **Le Roi des Crânes** | Grand crâne couronné original (pas de copie du Skull King Ankama) | Hiérarchie identique |
| Sirènes (2) | **Les Sirènes** (L'Ondine / La Nixe) | Deux silhouettes originales | Identiques |
| Fuites (5) | **Les Replis** (Fuite, Esquive, Recul, Brume, Dérobade) | Vagues/vent, cartes bleu-gris | Fuites |
| Butin (2) | **Butin de guilde** | Coffre ouvert / partage de kamas | Alliance +20 |
| Kraken / Baleine blanche | **Le Kraken des Abysses / La Baleine blanche** | Créatures mythiques originales | Effets identiques |
| Extension Pack | **7/8 de saison**, **0/14 de l'Almanax**, **15 joker des Songes**, **Mary Thorne → La Tisseuse**, **Second → Le Second du Roi**, **Raie tachetée → La Raie des Abysses**, **Supplice de la planche → La Planche**, **Casier de Davy Jones → Le Casier de Davy Jones**, **Dernière salve → La Dernière Salve** | Mêmes règles, noms propres évitant la reprise de personnages Ankama | Identiques |

- La table de correspondance officielle↔SigilOS vit dans **un seul fichier de données**
  (`src/lib/games/skull-king/catalog.ts`) : le moteur utilise des `cardId` stables (`S_G_07`,
  `P_RASCAL`, `X_KRAKEN`…) et l'UI/i18n résout les libellés, ce qui permet de revenir aux noms
  officiels si le user préfère.
- **Aucun personnage, costume, logo, décor ou capture Ankama** n'est dessiné/copié ; on s'inspire
  uniquement de l'ambiance (port, orage, forêt, sève, crâne, kamas) comme la skill
  `illustrations-gouache` l'impose. Les assets Dofus déjà versionnés au dépôt restent utilisables
  comme **petits emblèmes** (cf. §3.8) ; pour la portée publique, privilégier 100 % d'illustrations
  originales et faire valider les droits avant toute exploitation.

### 2.3 Direction artistique (DA Gouache Wakfu)

- **Table** : planche de bois usé peinte (`--da-*` uniquement), cadre de fenêtre `.da-window`,
  éclairage chaud/froid, **pas** de halos, dégradés lumineux, glassmorphism, ombres molles, violet,
  particules décoratives infinies. Le plateau illustré reste un **fond calme sous un voile de
  lisibilité** (skill `mini-jeux-web` §4).
- **Cartes** : bord irrégulier peint (trait 1,5-1,8 px façon `#da-rough`), grain unique par carte
  (pas de `filter: url()` par carte au runtime — c'est **cuit dans le WebP** au build), typographie
  `--da-font-title` (Barlow Condensed), numéros très lisibles, **icône de couleur + numéro** pour ne
  pas dépendre de la couleur seule (daltonisme), pas d'emoji-icône, pas d'icône IA.
- **Couleurs des cartes** (tirées de la palette DA existante, à figer dans un JSON de build, jamais
  en dur dans un composant) : Émeraude `--da-ok`/`--da-acc` (bloc émeraude), Ocre `--da-amber`/`--da-acc`
  (bloc ocre), Cauchemar `--da-acc` (bloc cauchemar bleu/cyan), Atout = encre `--da-ink`/`--da-outline`.
  Six combinaisons `data-block × data-theme` restent valides pour l'habillage UI ; les cartes gardent
  un contraste AA indépendant du thème (les valeurs exactes seront mesurées par `tests/unit/da-wakfu.test.ts`).

### 2.4 Règles supplémentaires « sauce SigilOS » (toutes optionnelles, chiffrées)

Toutes les variantes sont des **modules de config de salle** (`variants: {...}`) validés par Zod,
affichés dans le lobby avec une explication, et **désactivées par défaut**. Le moteur reste pur :
chaque module est un hook déterministe (avant mise, avant pli, après manche) sans I/O.

| Module | Règle proposée | Complexité ajoutée | Durée ajoutée | Classé ? | Équilibre / garde-fou |
|---|---|---|---:|---|---|
| **Mode Découverte** | Partie 5 manches (1-5 cartes) contre 2 bots + tutoriel au premier lancement ; pas de ladder | −1 (simplifié) | 5-8 min | Non | Aucun impact sur le classique |
| **Bots d'entraînement** | 3 niveaux : Mousse (légal aléatoire + mise heuristique), Capitaine (espérance de plis simple + couleurs), Amiral (rollouts Monte-Carlo bornés, RNG injecté, budget CPU < 50 ms) ; remplissent les sièges vides, libellés « bot » ; jamais classés | 0 (côté joueur) | Variable | Non | CPU plafonné (ws 0,5 vCPU) ; bots non classés |
| **Contrat de guilde** | 1 carte Contrat publique tirée par manche (deck de 8) : ex. « Remportez un pli avec un Pirate », « Capturez une Sirène », « Réussissez une mise 0 », « Prenez un 14 » → +10 pts au premier/tous ceux qui accomplissent (max +10/joueur/manche), **seulement si la mise est réussie** | +1 couche (objectif public) | +0 à +3 min | Non (ou preset casual) | Pas de kingmaking ciblé, objectif vérifiable par le moteur ; un seul contrat actif |
| **Série de sève** | Mises réussies consécutives : +5 par manche au-delà de la 1re, plafond +20, remis à 0 sur échec ; affiché au HUD | +0,5 | +0 min | Option casual | Bonus plafonné, pas cumulatif avec Rascal (désactivé si Rascal) |
| **Reliques de guilde (2 cartes)** | 2 cartes spéciales ajoutées au deck : jouées comme Fuite ; à la fin de la manche, le joueur de la Relique gagne +15 si sa mise est réussie, et son capteur gagne +15 si sa mise est réussie (indépendants, pas d'alliance conditionnelle) | +1 carte / 2 lignes de score | +1-2 min | Non | Moins volatile que le Butin ; à tester en simulation |
| **Météo des Songes** | 1 événement public par manche (à partir de la manche 2, deck de 8) : ex. « Marée haute : les 14 rapportent double », « Calme plat : aucun bonus de capture », « Nuit noire : les mises 0 rapportent double », « Brume : pas de Kraken/Baleine ce tour » (sans effet si absents). Modifie **uniquement** le barème ou un flag de manche, jamais la légalité des coups | +1 | +1-2 min | Non | Événements à effets bornés, jamais de suppression de tour ; testés un par un |
| **Sabotage de sève** | 1 jeton par joueur et par partie ; après révélation des mises, un joueur peut dépenser son jeton pour **augmenter de +1 la mise d'un adversaire** (plafonnée à `cartes(r)`), annoncé publiquement. Pas de sabotage sur une mise 0 ? (choisir : 0→1 autorisé) | +1,5 | +1-2 min | **Non** (interaction forte) | Une fois par partie, pas d'effet au dernier pli ? (choisir) ; jamais en ladder |
| **Mode Tournoi / Saison** | Méta : séries de 3-5 parties, classement par rating (Elo/GLICKO-2) ou points de saison, tables Swiss, historique ; pas de règle de jeu modifiée | 0 en jeu | +10 min/session | Oui (preset : classique 2024, sans variantes) | Saisons mensuelles, reset doux, anti-smurf (min. parties) |
| **Mode Duel 2 joueurs** | Règle officielle du fantôme de Barbe-Grise (ou bot fantôme pour le solo) | 0 | 10-15 min | Non (ladder 3+) | Reprendre strictement §1.3/1.10 |

Estimation de durée de base : 3-6 joueurs, 10 manches ≈ **20-30 min** en présence, ≈ **18 min** en
ligne (BGA) ; avec avancées +5-10 min ; avec Extension Pack +8-12 min ; toutes les variantes
SigilOS casual cumulées +10-15 min. La complexité passe d'environ **2/5** (base) à **3/5** (avancées)
puis **4/5** (Extension Pack + 2 variantes SigilOS). [S11], [S13]

### 2.5 Presets de salle (à verrouiller dans le lobby)

| Preset | Cartes | Score | Pouvoirs pirates | Variantes SigilOS | Classé |
|---|---|---|---|---|---|
| **Découverte** | Base 70 | Classique | Non | Mode Découverte + 2 bots | Non |
| **Classique** | Base 70 | Classique | Non | Aucune | Oui |
| **Capitaine** | 70 + avancées (Kraken/Baleine/Butin) | Classique ou Rascal | Non | Aucune | Oui (config fixée) |
| **Légende** | 74 + Extension Pack | Classique | Oui | Aucune | Non (ou saison dédiée) |
| **Casual SigilOS** | 70/74/93 au choix | Classique ou Rascal | Option | Contrat, Série, Reliques, Météo, Sabotage (toggles) | Non |

### 2.6 Habillage « Le Chouque » — Île de Moon (piste thématique)

> **Statut** : **décision actée le 31/12/2026** — thème retenu : **« Le Chouque — Skull King à la sauce
> SigilOS »** (§7 Q1). Les lots **C1 (libellés/thème)** et **C3 (tutoriel, référence, lobby)** sont
> appliqués en affichage : catalogue `nameFr`, salon, tutoriel, référence, fil, Arène et page mini-jeux
> utilisent les noms du §2.6.5, **sans toucher aux règles, aux ids techniques ni au moteur**. La DA, le
> plateau et les visuels des cartes relèvent de **C2** ; les noms publics de repli et la validation
> juridique relèvent de **C4** (§2.6.8).

#### 2.6.1 Pourquoi le Chouque + l'Île de Moon

- Skull King est un jeu de **pirates, de bateau, de butin et de malédiction** ; l'arc du **Dofus Dokoko**
  sur l'Île de Moon fournit déjà dans le dépôt un univers complet et cohérent : 5 quêtes, 3 donjons,
  3 boss (Le Chouque, Moon, Kanniboul Ebil), une faune (Kokoko, Nodkoko, Grokoko, Tigrokoko), un
  équipage de PNJ et un trésor (l'œuf de Kokoko / le Dofus Dokoko).
- **Le Chouque** est un capitaine pirate **maudit** : passif « Malédiction Pirate », sorts « Coup de
  Sabre Maudit » et « Téléportation Spectrale », mécanique de **« Poisse »** qui transforme les
  victimes affaiblies en pirates aléatoires et invoque des pirates au contact
  (`public/game-data/unity-bestiary.json` id 230 ; `public/data/songes-bosses.json` id 64). Il
  endosse naturellement le rôle du **Skull King** (la figure dominante pirate) sans rien changer à la
  hiérarchie.
- **Moon** et sa **Servante** (totems, glyphes, Darkli Moon, délock élémentaire, remise à zéro tous
  les 6 tours — `songes-bosses.json` id 77, `unity-bestiary.json` id 226) donnent le versant
  **lunaire/mythique** qui manque à un simple thème pirate : parfait pour les **2 Sirènes** et pour
  les repères bleus/atout.
- Le **Bateau du Chouque** (donjon 91, boss Le Chouque, monstres Boomba, Nakunbra, Canondorf, Ricanif,
  Ivremor) et l'**Île de Moon** (Village Kanniboul, Arbre de Moon, canon de Moon, Plage de la Tortue,
  Forêt des Masques) donnent un **lieu de plateau** lisible : pont du navire amarré face à l'île.

#### 2.6.2 Lore sourcé (résumé court, sources internes)

**Chaîne « Koko Boy » — 5 quêtes, zone Île de Moon** (`prisma/seed-data/dofus-quests/dokoko-compiled.json` ;
recoupée par `public/game-data/dofusdex.json`, `public/game-data/achievements.json` id 1397 « Koko Boy ») :

| # | Quête (niv.) | PNJ (coords) | Lieu / donjon | Objets / objectifs clés |
|---:|---|---|---|---|
| 1 | **Partir un jour sans retour** (50) | Employée de l'agence Touriste (11,10) | Île de Moon | **Canon** pour se rendre sur l'île ; **Casque**, **Ailes en bois** |
| 2 | **Un parfum de vacances** (50) | Gropinson Cruaulé (33,12) | Île de Moon | **Pulpe macérée de Nodkoko** ×4, **Huile de foie de tortue** ×4, **Feuille de vieux grokoko** ×1 ; vaincre un **Vieux Grokoko** |
| 3 | **Un indigeste chez les indigènes** (60) | Gentil Organisateur Kanniboul (29,9), Kanniboul Ebil, Mamie Voudou | **Village Kanniboul** (donjon 27, boss **Kanniboul Ebil**) | Vaincre un Kanniboul en un combat ; voir Ebil puis Mamie Voudou |
| 4 | **Squelettes et amulette** (90) | Jack Martel (33,3), cabine du Chouque | **Village Kanniboul** + **Bateau du Chouque** (donjon 91, boss **Le Chouque**) | Vaincre le Chouque ; interroger 4 membres d'équipage ; vérifier l'alibi de **Gros Bob** ; identifier le voleur de l'amulette ; combat 4230 ; retour Mamie Voudou |
| 5 | **Rendez-vous avec la lune** (100) | Servante de Moon (31,7), Moon | **Arbre de Moon** (donjon 92, boss **Moon**) | Enterrer une jeune pousse + 5 doses d'**engrais de Moon** au pied d'un totem ; vaincre Moon ; voir Moon |

**Lieux & faune** : Île de Moon (zone commune) ; Village Kanniboul, Bateau du Chouque, Arbre de Moon,
Plage de la Tortue, Forêt des Masques, Chemin du Crâne (`dokoko-compiled.json`,
`public/game-data/dungeon-monsters.json`, `src/data/dofus-guild-missions.json`). La super-race 7
« **Créatures de l'île de Moon** » regroupe **Kannibouls de Moon** (20), **Tortues de Moon** (40) et
**Pirates de Moon** (41) (`public/game-data/monster-races.json`). Monstres des donjons
(`dungeon-monsters.json`) : Village Kanniboul = Kanniboul Ark/Eth/Jav/Sarbak/Tam + Ebil ; Bateau du
Chouque = **Boomba** (228), **Nakunbra** (229), **Canondorf** (231), **Ricanif** (4160), **Ivremor**
(4161) + Le Chouque ; Arbre de Moon = **Trukikol** (215), **Gloutovore** (216), **Fourbasse** (217),
**Dostrogo** (4162), **Domoizelle** (4163) + Moon. Faune koko (`unity-bestiary.json`,
`src/data/rush-monster-map.json`) : **Kokoko** (209), **Nodkoko** (218), **Tikoko** (208), **Grokoko**
(4152), **Grokoko Fuyard/Peureux/Colérique** (3624–3626), **Vieux Grokoko** (4202), **Tigrokoko**
(3640).

**Boss et mécaniques** (`unity-bestiary.json`, `songes-bosses.json`) :

- **Le Chouque** (230, niveau 90, 3 100–4 500 PV selon le grade, race Pirates de Moon) : passif
  **Malédiction Pirate** ; sorts **Coup de Sabre Maudit** (contact, état **Maudit**, −150 Puissance)
  et **Téléportation Spectrale**. En Songes : applique **Maudit**, coopère 1 mob par tour, frappe le
  plus proche et les alliés maudits, sa **Poisse** oneshot les personnages à ≤ 30 % PV et les
  remplace par un **pirate aléatoire**, et son coup au contact invoque un pirate si la cible est à
  ≤ 50 % PV (`songes-bosses.json` id 64).
- **Moon** (226, niveau 100, 3 700–5 300 PV) : sorts **Marteau de Moon**, **Choc Sismique**, **Face
  Cachée** ; en Songes : invoque un **Darkli Moon** (225, sorts Totem du Feu/Eau/Air/Terre, Obscure
  Singerie), un **totem** par tour + **glyphe** de même couleur, délock à 200 % de résistance,
  remise à zéro des totems/glyphes tous les 6 tours, échange de place via le Darkli.
- **Kanniboul Ebil** (2960, niveau 60) : passif **Bénédiction Moonesque**, sorts Ebilation, Bouboule,
  Inspiration Moonesque ; invoque la **Poupée Aycetroy** (2961, Frénésie Moonesque, Myopie Poupesque).

**Équipage / PNJ de l'Île de Moon** (`prisma/seed-data/npcs/npcs-client.json`) : Le Chouque (3017),
Jack Martel (3008), Servante de Moon (3007), Moon (160), Gros Bob (3026), Pilpoil (3027), Kaponor
(3028), Patréfin (3024), L'Égorgeur (3025), Mamie Voudou (3022), Nomoon (3030), Roidébur Ghonde
(3019), Forempomme (3020), Lucius Drago (3023), Grille (3029), Kanniboul Khau (3031), Kanniboul Ebil
(3021), Gropinson Cruaulé (151), Gentil Organisateur Kanniboul (1384).

**Trésor & succès** : Dofus **Dokoko** = œuf de Kokoko obtenu via les aventures flibustières
(`dokoko-compiled.json`, `public/module-dofus/Dofus_Dokoko.png`) ; succès **Koko Boy** (1397),
**Monnaie de singe** (1400), **T'as le look koko** (1401), **Un trésor bien enfoui** (1406),
**Bateau du Chouque** (1398), **Le Chouque (Duo/Dernier/Nomade)** (1399/1402/1403), **Kanniboul Ebil
(Duo/Zombie/Premier)**, **Moon (Duo/Versatile/Statue/brume)** (`public/game-data/achievements.json`).
Missions de guilde (`src/data/dofus-guild-missions.json`) : « Bateau du Chouque », « Arbre de Moon »,
« Expédition de Moon », « Régulation des Tortues/Kannibouls/Pirates de Moon », « Piller le Chouque »
(fête du Ripate).

#### 2.6.3 Ce qui fait un bon habillage Skull King

Sept ingrédients, tous ancrés dans l'arc Dokoko : **pirate** (Le Chouque), **bateau** (Bateau du
Chouque), **île** (Île de Moon), **malédiction/poisse** (Maudit, Poisse des pirates, pirates
invoqués), **équipage** (Jack Martel, Pilpoil, Gros Bob, Nomoon, L'Égorgeur, Mamie Voudou, Kaponor),
**trésor** (œuf de Kokoko, Dofus Dokoko, butin du Chouque), **lune/Moon** (Moon, Servante, Darkli,
totems et glyphes). Un bon habillage doit rester **lisible avant d'être joli** : 4 familles
distinctes en un coup d'œil (icône + couleur + numéro), aucun texte FR/EN gravé dans les images,
aucune image IA, zéro violet (DA), et un vocabulaire cohérent d'un écran à l'autre.

#### 2.6.4 Direction artistique hybride « Gouache Wakfu × pirate / Île de Moon »

- **Ancrage** : conserver les tokens `--da-*` et la grammaire Gouache Wakfu (planches peintes, bords
  irréguliers `#da-rough`, grain cuit dans le WebP, palette `src/app/da-wakfu.css` : émeraude, ocre,
  cauchemar bleu/cyan, encre — **jamais de violet**, pas de néon, pas de glassmorphism).
- **Hybride pirate / Île de Moon** : ajouter une couche de matières et de motifs **propres au Bateau
  du Chouque et à l'Île de Moon** sans singer un autre univers : **bois patiné** et pont de navire,
  **voiles** et **cordages**, **or terni**, **encre** et **sabre maudit**, **têtes de mort** discrètes,
  **vagues** et **lune** (croissant, glyphes, totems), **feuilles et pulpe** pour l'île. Les textures
  restent **peintes à la gouache** (templates SVG + grain), pas photoréalistes ni « briques ».
- **Fond de table** : pont du **Bateau du Chouque** amarré face à l'**Île de Moon** (Arbre de Moon,
  Plage de la Tortue au loin, canon de Moon) ; voile de lisibilité sombre/clair sous les cartes ;
  variante clair = jour brumeux sur l'île, sombre = nuit de lune / cale du navire ; le tout construit
  avec les tokens `--da-*` (pas de hex en dur dans les TSX).
- **Lisibilité des familles** : chaque famille garde sa couleur DA + un **emblème original distinct**
  + un **motif de bord** propre (feuille, pulpe/noix, carte/glyphe, pavillon) ; le numéro reste très
  lisible et neutre en langue ; icône de couleur + numéro pour le daltonisme (cf. §2.3). Aucun
  personnage, costume, logo ou décor Ankama n'est copié/généré ; pour le public, 100 % original
  (§3.8, §7 Q7).

#### 2.6.5 Mapping complet — noms d'affichage (ids techniques inchangés)

**Règle d'or** : seuls les **libellés affichés** (FR/EN, titres, aides, tutoriel, référence, lobby,
Panthéon) changent. Ne changent **jamais** : les `cardId` (`G01`…`K14`, `G07X`, `G00_14`, `P_ROSIE`,
`P_BENDT`, `P_RASCAL`, `P_JUANITA`, `P_HARRY`, `P_MARY`, `X_TIGER`, `X_SKULL_KING`, `X_MERMAID_1/2`,
`X_ESCAPE_1..5`, `X_KRAKEN`, `X_WHALE`, `X_LOOT_1/2`, `X_WILD15`, `X_FIRST_MATE`, `X_STINGRAY`,
`X_WALK_PLANK`, `X_DAVY_JONES`, `X_LAST_VOLLEY`), les `suit` `G/Y/B/K`, les `family`/`category`,
les `power` (`rosie`, `bendt`…), les ids de presets (`classique`, `capitaine`, `legende`), les ids de
bots (`mousse`, `capitaine`), `gameId: "skullking"`, les noms d'événements Socket.IO, les enums
Prisma, `ruleVersion: "2024.1"`, les clés localStorage et les noms de fichiers d'assets
(`{cardId}-{taille}.webp`). Le catalogue porte aujourd'hui les libellés FR (`nameFr`, `SUIT_NAMES_FR`
dans `src/lib/games/skull-king/catalog.ts`) ; les clés i18n `games.skullKing.*` ne sont pas encore
branchées dans `src/lib/i18n/locales/{fr,en}.ts` — la couche de thème doit être l'unique source des
libellés, reprise ensuite par l'i18n.

**Nom du jeu** : **nom retenu le 31/12/2026 : « Le Chouque — Skull King à la sauce SigilOS »**
(titre court affiché : « Le Chouque », kicker « Skull King × SigilOS »). Variante non retenue :
« Le Butin du Chouque » ; pour une ouverture **publique** sans nom Ankama, repli original
**« Le Butin de Moon »** (à valider juridiquement, §2.6.8).

**Univers / plateau** : pont du **Bateau du Chouque** amarré face à l'**Île de Moon** ; canon de Moon
comme point d'entrée ; décor de fond Arbre de Moon / Plage de la Tortue ; thème clair = jour brumeux,
sombre = nuit de lune. Le tapis de table reste une zone calme sous voile de lisibilité.

**4 familles de couleur** (mêmes couleurs DA, mêmes codes `G/Y/B/K`, mêmes mécaniques) :

| Code | Famille officielle / actuelle | Nom d'affichage proposé | Emblème / illustration (Gouache × pirate) | Ancrage interne |
|---|---|---|---|---|
| `G` | Perroquet vert / Plume d'Émeraude | **Feuille de Vieux Grokoko** | Feuille nervurée peinte, bord émeraude | Objet de quête « Un parfum de vacances » (`dokoko-compiled.json`) |
| `Y` | Coffre jaune / Coffre de Kamas | **Pulpe macérée de Nodkoko** (court : « Pulpe de Nodkoko ») | Noix/pulpe ocre-ambre, éclat de kama | Objet de quête ×4 + Nodkoko (218) ; `dokoko-compiled.json` |
| `B` | Carte au trésor (violet) / Carte des Songes | **Carte de Moon** | Carte pliée + croissant de lune/glyphe, bleu cauchemar | Île de Moon, glyphes de Moon (`songes-bosses.json` id 77) |
| `K` | Drapeau pirate noir / Pavillon du Roi (atout) | **Pavillon du Chouque** | Pavillon noir encre, sabre maudit/tête de mort, cordage | « Poisse des pirates », Malédiction Pirate (`songes-bosses.json` id 64) |

**Figures, cartes spéciales et extension** (noms d'affichage ; mécaniques inchangées) :

| Carte / id stable | Nom actuel | Nom d'affichage proposé (Le Chouque) | Idée d'illustration / justification lore |
|---|---|---|---|
| `X_SKULL_KING` | Le Roi des Crânes | **Le Chouque** | Capitaine pirate spectral, sabre maudit, chapeau à tête de mort ; Malédiction Pirate et Poisse (`unity-bestiary.json` 230, `songes-bosses.json` 64) |
| `X_MERMAID_1` | L'Ondine | **Servante de Moon** | Prêtresse lunaire, glyphes et voile clair ; PNJ 3007 (`npcs-client.json`) |
| `X_MERMAID_2` | La Nixe | **Moon** (alt. **Darkli Moon**) | Entité lunaire à totems/glyphes ; boss 226 (alt. 225) ; bat le Chouque dans le cycle |
| `X_TIGER` | La Panthère des Brumes | **Tigrokoko** (alt. **Vieux Grokoko**) | Félin-Grokoko à double glyphe Pirate/Fuite ; monstre 3640 (alt. 4202) |
| `P_ROSIE` | La Marmitaine (Rosie) | **Jack Martel** | Le bosco qui désigne l'entameur suivant ; PNJ 3008, cabine du Chouque, mène l'enquête de la quête 4 |
| `P_BENDT` | Le Contrebandier (Bendt) | **Pilpoil** | Le chapardeur (pioche 2, défausse 2) ; membre d'équipage PNJ 3027 |
| `P_RASCAL` | Le Parieur (Rascal) | **Gros Bob** | Le parieur (pari 0/10/20) ; alibi à vérifier dans la quête 4, PNJ 3026 |
| `P_JUANITA` | L'Oracle (Juanita) | **Nomoon** | L'oracle de Moon (regarde le paquet non distribué) ; PNJ 3030 |
| `P_HARRY` | Le Colosse (Harry) | **L'Égorgeur** | Le colosse (ajuste sa mise ±1) ; PNJ 3025 |
| `P_MARY` | La Tisseuse (Mary Thorne) | **Mamie Voudou** | La vaudoue qui force une carte au pli suivant (poupée) ; PNJ 3022, quêtes 3 et 4 ; alt. **Kanniboul Ebil** + Poupée Aycetroy (2960/2961) |
| `X_FIRST_MATE` | Le Second du Roi | **Kaponor, Second du Chouque** (affiché « Kaponor ») | Second de l'équipage, copie les pouvoirs des pirates capturés ; PNJ 3028 |
| `X_LOOT_1` / `X_LOOT_2` | Butin de guilde | **Œuf de Kokoko** (alt. **Butin du Chouque**) | L'œuf de Kokoko / Dofus Dokoko, trésor de l'Île de Moon ; `Dofus_Dokoko.png`, `dokoko-compiled.json` |
| `X_ESCAPE_1` | Fuite | **Nodkoko** | Petite créature koko qui détale (218) |
| `X_ESCAPE_2` | Esquive | **Grokoko Fuyard** | Grokoko qui fuit (3624) |
| `X_ESCAPE_3` | Recul | **Grokoko Peureux** | Grokoko craintif (3625) |
| `X_ESCAPE_4` | Brume | **Brume de Moon** | Brume lunaire sur l'île |
| `X_ESCAPE_5` | Dérobade | **Tikoko** | Petit koko insaisissable (208) |
| `X_KRAKEN` | Le Kraken des Abysses | **La Tortue Colossale de Moon** (alt. garder « Le Kraken des Abysses ») | Race Tortues de Moon (40), renverse le pli |
| `X_WHALE` | La Baleine blanche | **La Baleine de Moon** (alt. garder « La Baleine blanche ») | Cétacé blanc croisant au large de la Plage de la Tortue |
| `X_STINGRAY` | La Raie des Abysses | **La Raie de Moon** | Raie tachetée des eaux de l'île |
| `X_WILD15` | 15 joker des Songes | **Le 15 de Moon** | Joker lunaire (couleurs jaune/bleu/vert, jamais noir) |
| `X_WALK_PLANK` | La Planche | **La Planche du Chouque** | Planche du pont du Bateau du Chouque |
| `X_DAVY_JONES` | Le Casier de Davy Jones | **Le Casier des Noyés** (alt. conserver « Le Casier de Davy Jones ») | Épaves et créatures marines englouties |
| `X_LAST_VOLLEY` | La Dernière salve | **La Dernière Salve du Chouque** (ou conserver « La Dernière salve ») | Bordée de canons du navire (Canondorf, `icon-canon-moon`) |
| `?07X` / `?08X` | 7 / 8 de saison | **7 / 8 de la Marée** | Cartes couleur supplémentaires (mêmes règles) |
| `?00_14` | 0/14 de l'Almanax | **0/14 du Cycle de Moon** | Écho des totems/glyphes remis à zéro tous les 6 tours par Moon |

- **Rangs 1 à 14** : restent des **chiffres** (aucun renommage des règles ni des valeurs) ; seul le
  nom de la famille (et l'illustration) change : « Feuille de Vieux Grokoko 7 », « Carte de Moon 14 »…
- **Équipage secondaire / noms de réserve** (pour les prochaines cartes, les pouvoirs, les bots ou
  les messages) : **Patreffin**, **Roidébur Ghonde**, **Forempomme**, **Lucius Drago**, **Grille**,
  **Kanniboul Khau**, **Kanniboul Ebil**, **Gropinson Cruaulé**, **Gentil Organisateur Kanniboul**,
  **Vieux Grokoko**, **Kokoko** (`npcs-client.json`). Aucun de ces noms n'est Ankama-safe pour le
  public : voir §2.6.8.
- **Libellés système à adapter** (mêmes ids) : `SkullKingScore.tsx` (« Pirate capturé par le
  Chouque », « Chouque capturé par une Sirène »), `ui.ts`
  (`SKULL_KING_RESOLUTION_EFFECT_LABELS.skull` = « Le Chouque impose sa loi »), `lobby-copy.ts`
  (noms des pirates, Kraken/Baleine/Butin, cartes légendaires), `arena-registry.ts` (titre,
  tagline, description, message de maintenance, `ladderLabel`, `ladderRole` « Flibustier »),
  `src/app/dashboard/[guildId]/mini-jeux/page.tsx`, `src/app/god/mini-games/mini-games-god-client.tsx`,
  `src/components/tour/tour-provider.tsx`, `SkullKingGame.tsx` (titre), `SkullKingLobby.tsx`
  (descriptions des options/presets).

**Presets de salle** (ids `classique` / `capitaine` / `legende` inchangés ; seuls les libellés
changent) :

| Id stable | Libellé actuel | Libellé proposé | Contenu (inchangé) |
|---|---|---|---|
| `classique` | Classique | **Mousse** | 70 cartes, règles de base 2024, sans pouvoir |
| `capitaine` | Capitaine | **Flibustier** | 74 cartes (Kraken/Tortue, Baleine, 2 Butins) + pouvoirs des 5 pirates |
| `legende` | Légende | **Capitaine du Chouque** | 93 cartes (avancées + légendaires) + pouvoirs |

> Les bots gardent leurs ids `mousse` / `capitaine` (affichés « Bot Mousse », « Bot Capitaine ») :
> ne pas confondre avec le libellé du preset ; si besoin, renommer les bots en « Moussaillon /
> Quartier-maître » dans un lot séparé.

**Tutoriel et référence** :

- `src/lib/games/tutorials/skull-king.ts` : `kicker` « Le Chouque », `title` « Comment jouer au
  Chouque ? », `subtitle` « Annonce tes plis, lis la mer et prends le butin. » ; les 7 étapes gardent
  leurs `id` et `scene` techniques (`skull-bid`, `skull-suits`, `skull-cycle`, `skull-trick`,
  `skull-advanced`, `skull-score`, `skull-lobby`) ; textes et démo adaptés : cycle « Pirate > Sirène >
  Chouque > Pirate », mini-pli `P_ROSIE` (Jack Martel) / `X_MERMAID_1` (Servante de Moon) /
  `X_SKULL_KING` (Le Chouque), la bonne réponse reste la Sirène (index 1).
- `src/components/games/tutorial/TutorialScene.tsx` : libellé du cycle « Pirate > Sirène > Chouque >
  Pirate » ; mêmes scènes visuelles, éventuellement habillées Gouache × pirate/lune.
- **Aide & référence** (à produire, §6 L7/ROADMAP) : reprendre les noms ci-dessus, le cycle, les
  bonus (« Pirate capturé par le Chouque », « Chouque capturé par une Sirène ») et les presets
  Mousse / Flibustier / Capitaine du Chouque.

#### 2.6.6 Ressources locales disponibles (mesurées)

| Ressource | Chemin | Format / taille | Usage proposé |
|---|---|---|---|
| Portrait Le Chouque | `public/images/songes-bosses/230_Le Chouque.png` | PNG 256×256, 47,5 Ko | Emblème/portrait du Chouque, carte `X_SKULL_KING` (interne), fiche boss |
| Portrait Moon | `public/images/songes-bosses/226_Moon.png` | PNG 256×256, 37,2 Ko | Sirène `X_MERMAID_2`, décor lunaire, fiche boss |
| Portrait Kanniboul Ebil | `public/images/songes-bosses/2960_Kanniboul Ebil.png` | PNG 256×256, 48,3 Ko | Boss Village Kanniboul, alternative `P_MARY` |
| Dofus Dokoko | `public/module-dofus/Dofus_Dokoko.png` | PNG 128×128, 15,8 Ko | Butin `X_LOOT_1/2`, logo/vignette de l'univers |
| Icônes de lieux | `public/assets/dofus/map-layers/icon-canon-moon.png` (57×62), `icon-boat.png` (57×64), `icon-brigandin.png` (57×64), `icon-boss.png` (127×128) | PNG | Canon de Moon, bateau, pirate, boss (jetons/lobby/tutoriel) |
| Icônes de jeu | `public/assets/dofus/game-icons/` (53 fichiers, ~135 Ko) : `crown.png` 64×64, `chest.png` 32×32, `flag.png` 64×64, `kamas.png` 26×24, `treasure-map.png` 64×64, `dofus.png` 46×56, `almanax.png` 56×56, `parchment.png` 64×64, `shiny-sword.png` 28×28… | PNG | Emblèmes discrets et pictos d'interface |
| Visuel de donjon | `public/game-data/dungeons/arbre-de-moon.webp` | WebP 128×128, 3,9 Ko | Seul visuel de donjon de la chaîne présent (Village Kanniboul et Bateau du Chouque absents) |
| Monstres (races) | `public/game-data/monsters/` (63 WebP 128×128) | WebP | **Aucun** fichier pour Kannibouls de Moon, Pirates de Moon, Tortues de Moon ni Créatures de l'île de Moon (vérifié) |
| Boss (Songes) | `public/images/songes-bosses/` (168 PNG 256×256) | PNG | Fiches/modales ; 3 entrées utiles (230, 226, 2960) |
| Données de lore | `prisma/seed-data/dofus-quests/dokoko-compiled.json`, `prisma/seed-data/npcs/npcs-client.json`, `public/game-data/dofusdex.json`, `public/game-data/achievements.json`, `public/game-data/dungeon-monsters.json`, `public/game-data/monster-races.json`, `public/data/songes-bosses.json` (148 fiches), `public/game-data/unity-bestiary.json` (5 205 entrées), `src/data/rush-monster-map.json`, `src/data/dofus-guild-missions.json` | JSON | Source unique des noms, ids, mécaniques et descriptions |
| Cartes/plateau actuels | `public/assets/games/skull-king/` : `board/table-1600.webp` (1600×1000), `table-mobile-900.webp` (900×1200), `cards/v1/` (285 fichiers : 93 cartes × 3 tailles 560×870 / 420×653 / 280×435 + dos × 3 + manifest) | WebP | Base du pipeline existant (`scripts/build-skull-king-cards.mjs`, `scripts/skull-king-art-map.json`) |
| Illustrations DA | `public/assets/illustrations/` (15 WebP) | WebP | En-têtes Gouache existants ; aucune scène Île de Moon |

**Ce qui manque pour une refonte complète** : illustrations originales des 5 pirates/équipage
(Jack Martel, Pilpoil, Gros Bob, Nomoon, L'Égorgeur, Mamie Voudou, Kaponor…), des 2 Sirènes, de la
Tigresse, des 5 Fuites, du 15 joker, des 3 Créatures marines, des 4 familles et du dos de carte ;
fond de table/plateau « pont du Bateau du Chouque × Île de Moon » (1600×1000 et 900×1200) ; grande
illustration d'ambiance pour le lobby/tutoriel/landing ; visuels de donjons Village Kanniboul et
Bateau du Chouque ; portraits de PNJ (les `look` de `npcs-client.json` ne sont pas des images) ;
icônes locales des objets de quête (Casque, Ailes en bois, Pulpe, Huile de foie de tortue, Feuille
de vieux grokoko : seules des URLs externes DofusDB figurent dans le JSON compilé) ; carte/plan de
l'Île de Moon.

#### 2.6.7 Droits & public

- **Rappel dépôt public** : aucune nouvelle image Ankama n'est copiée, générée ou capturée ; les
  visuels Dofus déjà versionnés (PNG 256×256, icônes, Dokoko, donjons, captures) restent réservés à
  l'**usage interne / bêta de guilde** et ne doivent pas partir dans une offre publique ou
  commerciale. Pour le public : **100 % de visuels originaux** (templates Gouache + pipeline
  `build-skull-king-cards`, option `assetsTheme: "original"`), emblèmes Dofus uniquement en interne.
- **Noms propres** : « Le Chouque », « Île de Moon », « Moon », « Kokoko », « Dokoko », « Kanniboul
  Ebil », « Bateau du Chouque » sont des termes Dofus ; c'est une **inspiration à valider** avant
  toute exploitation publique. Prévoir un jeu de noms **publics originaux** (ex. « Le Butin de
  Moon » / « Le Capitaine Maudit » / « L'Île de la Lune » — à trancher) et éviter toute reprise de
  logo, carte ou artwork. Aucune validation juridique n'est faite dans ce lot (renvoi §7 Q1/Q7).

#### 2.6.8 Plan de migration par lots (sans casser le moteur)

| Lot | Contenu | Fichiers / points d'appui | Effort estimé | Risques / garde-fous |
|---|---|---|---|---|
| **C0 — Doc + décision de nom** (ce lot) | Cette section ; trancher le nom avec le user (§7 Q1) | `docs/plans/PLAN-SKULL-KING.md` | 0,5 j | Aucun code ; décision actée ensuite le 31/12/2026 (§7 Q1), appliquée en C1/C3 |
| **C1 — Couche de libellés/thème** | Introduire un thème d'affichage (ex. `SkullKingThemeId = "roi-des-cranes" \| "chouque"` dans un module pur `src/lib/games/skull-king/theme.ts`, défaut = thème actuel) : noms de familles/cartes/presets, libellés `ui.ts`, `lobby-copy.ts`, `arena-registry.ts`, `SkullKingGame/Lobby/Score/Table`, tutoriel, tour, God, page mini-jeux. **Ids techniques inchangés** ; `nameFr` historique conservé ou dérivé du thème ; futur miroir i18n FR/EN | `src/lib/games/skull-king/{theme,catalog,ui,lobby-copy,protocol}.ts`, `src/lib/games/arena-registry.ts`, `src/components/games/**`, `src/components/tour/tour-provider.tsx`, `src/app/**`, `src/lib/games/tutorials/skull-king.ts` | 1–2 j | Tests à adapter (assertions en dur) : `skull-king-lisibilite` (noms des 4 couleurs), `skull-king-spectacle` (Plume/Coffre, « Roi des Crânes »), `skull-king-salon-clair` (La Marmitaine), `skull-king-table-lisible`, `skull-king-ui` (titre tuto, `P_ROSIE`, `X_SKULL_KING`, titre Arène, God), `mini-jeux-tutoriel*`, `skull-king-cadre`/`room` (titres de describe + messages maintenance). Interdits : renommer un `cardId`, un `suit`, un `preset.id`, un `BotLevel` ou un `gameId` ; garder les tests en vérifiant le nouveau libellé (jamais supprimer un test) |
| **C2 — Cartes, plateau, DA** | Mettre à jour `scripts/skull-king-art-map.json` (emblèmes/sources/palette par `cardId`, titre) et le générateur si besoin ; régénérer `public/assets/games/skull-king/cards/v1/*` + `board/*` + `manifest.json` via `scripts/build-skull-king-cards.mjs` ; DA hybride Gouache × pirate/lune | `scripts/skull-king-art-map.json`, `scripts/build-skull-king-cards.mjs`, `public/assets/games/skull-king/**`, `tests/unit/skull-king-cards.test.ts` | 2–4 j (+ temps d'illustration) | Manifest/hash et tests d'assets à mettre à jour ; aucun texte dans les WebP ; 0 métadonnée (`node scripts/check-media-metadata.mjs`) ; poids cibles ; fond de table lisible ; ne pas embarquer d'art Ankama dans le build public |
| **C3 — Tutoriel, référence, lobby** | Réécrire `skull-king.ts` (kicker/titre/étapes/démo), `TutorialScene.tsx`, `lobby-copy.ts` (options, pouvoirs des pirates), aide & référence, écran de score, messages de résolution | `src/lib/games/tutorials/skull-king.ts`, `src/components/games/tutorial/**`, `src/components/games/skull-king/**`, `src/lib/games/skull-king/{ui,lobby-copy}.ts` | 1–2 j | `mini-jeux-tutoriel*`, `skull-king-ui`, `skull-king-spectacle` ; conserver `scene`/`demo.kind` techniques et la persistance localStorage ; vérifier clavier/aria et 390/768/1024/1440 |
| **C4 — Assets originaux pour le public** | Illustrations 100 % originales (Gouache × pirate/lune) de toutes les familles/figures/plateau/logo ; noms publics de repli ; validation juridique | `public/assets/games/skull-king/**`, `scripts/skull-king-art-map.json`, `docs/plans/PLAN-SKULL-KING.md` §7 Q1/Q7 | 5–10 j (art + validation) | Condition d'ouverture publique ; aucun nom/visuel Ankama ; contrôle métadonnées + revue visuelle planche contact |

Ordre conseillé : **C0 → C1 → C2 → C3** pour la bêta interne (chaque lot = 1 PR vers `dev`, tests
verts, `tsc`, `lint`), puis **C4** avant toute ouverture publique (§6 L10). Le moteur, le serveur, la
persistance et les règles ne changent **pas** : si un lot touche `reducer.ts`, `resolve-trick.ts`,
`scoring.ts`, `view.ts` ou le serveur, c'est un défaut de périmètre.

---

## 3. Architecture technique

### 3.1 Principes et arborescence cible

**Ordre imposé** (skill `mini-jeux-web`) : **règles pures → serveur autoritaire → rendu**.

```
src/lib/games/skull-king/            # moteur pur, zéro I/O, zéro Math.random
  catalog.ts                         # 74/93 cartes, types, couleurs, pouvoirs, noms i18n key
  deck.ts                            # buildDeck(config), validation quantité
  rng.ts                             # Rng injectable (crypto.randomInt côté serveur, seed tests)
  types.ts                           # GameState, PlayerState, TrickState, Action, RulesConfig
  reducer.ts                         # createGame, applyAction, transitions, version
  legal-moves.ts                     # cartes jouables, déclarations requises, prompts
  resolve-trick.ts                   # étape §1.8 isolée et testable
  scoring.ts                         # classique, Rascal, bonus, alliances, side bets
  variants.ts                        # hooks Contrat/Série/Reliques/Météo/Sabotage
  view.ts                            # viewFor(state, viewerId) -> PlayerView filtrée
  bots/
    mousse.ts / capitaine.ts / amiral.ts / index.ts
src/server/games/SkullKing/          # Socket.IO + persistance + cycle de vie
  SkullKingManager.ts                # salles, identité, rate limit, maintenance, events Zod
  SkullKingRoom.ts                   # orchestration, timers endsAt, phase ABILITY_PENDING
  persistence.ts                     # snapshot match, fin de partie idempotente, ladder
  ratings.ts                         # Elo/points (si mode tournoi)
  card-art/                          # (build-time) templates SVG/data, voir §3.8
src/components/games/skull-king/     # UI (voir §3.7) + composants du socle §4
src/components/games/tutorial/       # MiniGameTutorial réutilisable (§4.3)
src/lib/games/tutorials/             # contenus Guesser/Bomb/Atelier/SkullKing
src/app/dashboard/[guildId]/mini-jeux/skull-king/page.tsx
src/app/sigil-guesser/**             # (plus tard) salle publique si portabilité
scripts/build-skull-king-cards.ts    # pipeline cartes HD (§3.8)
public/assets/games/skull-king/cards/v1/*.webp + manifest.json
```

### 3.2 Moteur de règles pur (déterministe, testable)

- **Machine à états** :

```
LOBBY -> ROUND_START (deal) -> BIDDING -> BID_REVEAL -> TRICK_PLAY
      -> (ABILITY_PENDING | TRICK_RESOLVE) -> TRICK_PLAY ... -> ROUND_SCORING
      -> (ROUND_START | GAME_END) ; GAME_END -> LOBBY (rejouer) ; ABORTED (kill/abandon)
```

- **Phases et actions** (toutes validées par `legal-moves` **serveur** puis revalidées par le
  moteur pur ; le client ne calcule jamais un score ni un tirage) :

| Phase | Actions client (intention) | Réponse serveur |
|---|---|---|
| `LOBBY` | `config:update`, `ready:toggle`, `start` (hôte), `leave`, `addBot/removeBot` (hôte) | état lobby filtré |
| `ROUND_START` | aucune (deal auto, `endsAt` court) | mains filtrées, `round`, `cardsDealt` |
| `BIDDING` | `bid:submit { value, actionId, expectedVersion }` | révélation simultanée quand tous ou timer |
| `TRICK_PLAY` | `card:play { cardId, declaration?, wildSuit?, actionId, expectedVersion }` | nouvelle carte, `turnSeat`, `endsAt` |
| `TRICK_RESOLVE` | aucune (auto) + `choice` éventuel : `walkPlankTarget`, `lastVolleyCard`, `mermaid` etc. | événements de pli, gagnant, points |
| `ABILITY_PENDING` | `ability:use` / `ability:skip` ; sous-choix : `ability:chooseLeader`, `ability:exchange` (défausse), `ability:sideBet`, `ability:peek` (info privée), `ability:adjustBid`, `ability:forceCard` | effets, mise à jour main / mise / prochain entameur |
| `ROUND_SCORING` | `round:continue` (ou auto après 2-3 s) | scores détaillés par joueur |
| `GAME_END` | `rematch` (hôte) | classement final, résultat persistant |

- **Déterminisme** : `applyAction(state, action, rng)` ne lit ni l'heure ni le réseau ; les timers
  sont des actions serveur (`{type:"timeout", phaseToken}`) appliquées par le manager. Le shuffle
  Fisher-Yates utilise `crypto.randomInt(0, i + 1)` côté serveur ; en test, un PRNG seedé est injecté.
  Aucun `Math.random()` dans `src/lib/games/skull-king/**` (verrou de test).
- **Invariants testés** :
  - `somme(plis gagnés) + plis détruits (Kraken/Baleine/Raie écartés) = nb de plis de la manche`
    (avec Dernière salve : nombre de plis reste `cartes(r)` moins les plis sautés — comptabiliser) ;
  - nombre de cartes par joueur = `cartes(r)` au début, décroît d'exactement 1 par carte jouée
    (Dernière salve : 2 d'un coup puis 1 pli sauté) ; conservation totale des cartes du deck
    (en main + paquet + défaussées + plis + écartées = deck size) ;
  - une carte ne peut jamais être jouée deux fois ; un joueur ne joue que sur son tour ;
  - chaque action a un `version` strictement croissant ; rejouer la même `actionId` est un no-op ;
  - les scores classiques et Rascal sont recalculables à partir de l'historique des plis et mises.
- **Version de règles** : `ruleVersion: "2024.1"` + `variants` sérialisés dans la config ; une
  évolution de règle incrémente la version et n'invalide pas les matchs terminés.

### 3.3 Protocole Socket.IO et vues filtrées

- **Événements entrants** (Zod `.strict()`, longueurs/plages bornées) :

| Événement | Charge utile (résumé) | Rate limit indicatif |
|---|---|---|
| `skullking:room:join` | `{ roomId (regex), spectate?: boolean }` (guildId lu dans `socket.handshake.query`, jamais dans le payload) | 10 / 10 s / userId |
| `skullking:room:leave` / `room:list` | `{}` | 20 / 10 s |
| `skullking:room:create` | `{ config: ConfigSchema, isPublic?: boolean }` | 5 / 30 s |
| `skullking:room:config` | `{ config: Partial<ConfigSchema> }` (hôte, lobby seulement) | 10 / 10 s |
| `skullking:ready` | `{ ready: boolean }` | 10 / 10 s |
| `skullking:start` / `rematch` | `{}` (hôte, tous prêts) | 5 / 10 s |
| `skullking:bid` | `{ value: int 0..max, actionId: uuid, expectedVersion: int }` | 5 / 5 s |
| `skullking:play-card` | `{ cardId: string max 24, declaration?: enum, wildSuit?: enum, actionId, expectedVersion }` | 10 / 5 s |
| `skullking:ability` | `{ kind: enum, payload borné, actionId, expectedVersion }` | 10 / 5 s |
| `skullking:sync:request` | `{}` | 5 / 5 s |
| `skullking:spectate` | `{ roomId }` (état public uniquement) | 10 / 10 s |

- **Événements sortants** : `skullking:state` (vue filtrée personnalisée **émise socket par socket**),
  `skullking:event` (événements de jeu publics : pli joué, gagnant, scores, pouvoir — jamais une
  carte cachée), `skullking:private` (Juanita peek, main après échange, carte forcée par Mary
  Thorne — uniquement au socket concerné), `skullking:error` (`{ code, message, retryable }` sans
  détail interne), `skullking:room:list` (salles publiques de la guilde).
- **Vue filtrée** (`viewFor` dans `view.ts`) : `self` = main complète + sa mise tant que non
  révélée ; `players[]` = `{ userId, userName, avatar, seat, connected, isBot, score, bid: null |
  number, tricksWon, handCount, isReady, isHost }` ; `table` = plis en cours (cartes publiques),
  plis terminés (cartes + gagnant), historique agrégé ; `deckCount` ; jamais `deckOrder`, jamais les
  mains adverses, jamais les cartes non distribuées (sauf événement `private` du pouvoir Juanita,
  limité au joueur et non persistant dans l'état client). **Test de fuite** : sérialiser la vue de
  chaque socket et vérifier qu'aucun `cardId` d'une main adverse / du deck n'apparaît.
- **Identité** : `resolveGameIdentity(socket, guildId)` (déjà utilisé par Bomb/Atelier) ; le
  `guildId` provient de la session + appartenance ACTIVE vérifiée serveur ; un invité public futur
  utilise `resolvePublicGuestIdentity` et un scope `public:` séparé (jamais de ladder de guilde).
- **Rate limit** : helper `rateLimit()` existant (Redis, fail-closed, fallback mémoire borné) clé
  `skullking:<event>:<userId>` ; plafond par socket + par room.
- **Maintenance / module** : `getMiniGameAvailability("skullking")` (cache 30 s, fail-closed) à
  l'entrée et sur chaque action sensible ; `isModuleEnabled(guildId, "minigames")` sur la page ;
  ajouter `SKULLKING: "skullking"` à `MINI_GAME_IDS` (`src/server/games/mini-games-status.ts`,
  actuellement 3 IDs) et le libellé dans l'UI God `/god/mini-games` (liste à vérifier par
  `grep` avant modification).
- **Reconnexion** : `connectionStateRecovery` 2 min déjà activé ; ré-associer `userId → roomId`,
  renvoyer la vue filtrée + `endsAt` ; si le joueur revient après le timer, le serveur a déjà
  appliqué l'action par défaut (mise 0 / carte légale auto / skip pouvoir) et le client se resynchronise.
- **Timers** : aucun `setInterval` par joueur ; un seul timer par phase/room (`setTimeout` calculé
  depuis `endsAt`), `endsAt` monothread epoch ms dans l'état ; client anime avec `endsAt - Date.now()`
  et `document.hidden` coupe les ticks ; l'horloge serveur est seule autoritaire.

### 3.4 Sécurité / anti-triche (invariants AGENTS.md §5)

- Auth WS obligatoire (middleware `getToken` déjà en place ; `WS_AUTH_ENABLED` kill-switch
  interdit en prod par `assertWsAuthPolicy`), identité et guilde **résolues serveur** ; aucun
  `userId`/`guildId`/`pseudo` de payload utilisé.
- **Aucune information cachée** dans le payload avant révélation : pas de deck, pas de mains
  adverses, pas de cartes forcées visibles des autres, pas de `cardId` attendu ; la vue filtrée est
  la seule source d'affichage.
- **Mélange** : `crypto.randomInt` côté serveur uniquement ; pas de seed côté client ; le paquet
  ordonné vit en mémoire/snapshot serveur.
- **Validation** : Zod borné sur chaque event + validation métier par le moteur (tour, siège,
  carte en main, couleur demandée, déclaration obligatoire, pouvoir disponible, mise dans 0..N,
  version attendue) ; refus silencieux ou `skullking:error` générique.
- **Garde d'état** : `actionId` (idempotence) + `expectedVersion` (optimistic concurrency) ; une
  action périmée/dupliquée ne modifie rien ; persistance conditionnelle
  `updateMany({ where: { id, stateVersion } })` ou transaction.
- **RBAC / salle** : hôte seul pour config/start/rematch ; capacité 2-9 (selon extension) ; un
  joueur ne peut pas rejoindre la salle d'une autre guilde ; spectateur ne peut émettre que
  join/leave/sync (toute action de jeu refusée côté serveur).
- **Rate limit** fail-closed Redis + plafond de taille de payload (1 Mo global déjà présent, events
  bornés < 1 Ko) ; pas de boucle infinie de bots/timers ; plafond de salles par guilde (ex. 20) et
  de joueurs (9) ; nettoyage des salles vides comme Bomb/Atelier (timer 10 s `.unref()`).
- **Logs** : `logger` uniquement, jamais `console.log` ; événements structurés sans PII (pas de
  snowflake Discord, pas de pseudo/email dans les logs d'erreur ; `userId` hashé ou omis, `roomId`
  opaque) ; pas de cartes/mains dans les logs.
- **Fail-closed** : DB/Redis en panne → jeu refusé (statut maintenance fail-closed ; rate limit
  fail-closed) plutôt qu'ouverture non protégée ; la persistance de fin de partie échouée n'empêche
  pas le résultat d'être affiché mais est retentée/idempotente et alertée (Sentry/logger).
- **Tests de sécurité** : identité forgée refusée, guilde étrangère refusée, payload avec carte
  adverse rejeté par Zod ou par legal-moves, action hors tour rejetée, double action idempotente,
  fuite de vue (snapshot de payload), maintenance, rate limit, spectateur muet, reprise après
  reconnexion.

### 3.5 Persistance Prisma additive proposée (à valider avant migration)

> **Aucun changement de `prisma/schema.prisma` dans ce lot.** Proposition à valider par le user
> (procédure `prisma-change` : accord explicite, migration additive, `prisma migrate deploy` local,
> `prisma generate`, redémarrage `npm run dev`).

```prisma
enum SkullKingMatchStatus { LOBBY IN_PROGRESS FINISHED ABORTED }

model SkullKingMatch {
  id            String                @id @default(cuid())
  guildId       String                // convention mini-jeux : discordGuildId (cf. BombRank)
  hostUserId    String
  status        SkullKingMatchStatus  @default(LOBBY)
  ruleVersion   String                @default("2024.1")
  config        Json                  // preset, variantes, scoring, extension, isRanked
  stateJson     Json?                 // snapshot serveur complet (caché), vidé à la fin
  stateVersion  Int                   @default(0)
  playerCount   Int                   @default(0)
  isRanked      Boolean               @default(false)
  summaryJson   Json?                 // scores par manche, gagnant, statistiques agrégées
  startedAt     DateTime?
  finishedAt    DateTime?
  createdAt     DateTime              @default(now())
  updatedAt     DateTime              @updatedAt
  players       SkullKingMatchPlayer[]

  @@index([guildId, createdAt])
  @@index([guildId, status])
  @@index([status, updatedAt])
}

model SkullKingMatchPlayer {
  id          String          @id @default(cuid())
  matchId     String
  userId      String
  userName    String
  userAvatar  String?
  seat        Int
  isBot       Boolean         @default(false)
  finalScore  Int             @default(0)
  finalRank   Int             @default(0)
  roundsJson  Json?           // { round, bid, tricks, base, bonuses[], total }
  match       SkullKingMatch  @relation(fields: [matchId], references: [id], onDelete: Cascade)

  @@unique([matchId, seat])
  @@index([userId, matchId])
}

model SkullKingRank {
  id          String   @id @default(cuid())
  guildId     String
  userId      String
  userName    String
  userAvatar  String?
  rating      Int      @default(1000) // si mode tournoi/Elo
  bestScore   Int      @default(0)
  totalPoints Int      @default(0)
  gamesPlayed Int      @default(0)
  wins        Int      @default(0)
  updatedAt   DateTime @updatedAt

  @@unique([guildId, userId])
  @@index([guildId, rating])
  @@index([guildId, bestScore])
}

model SkullKingScore {
  id         String   @id @default(cuid())
  guildId    String
  matchId    String
  userId     String
  userName   String
  userAvatar String?
  score      Int
  placement  Int
  createdAt  DateTime @default(now())

  @@unique([matchId, userId])
  @@index([guildId, createdAt])
  @@index([guildId, score])
}

/// Portabilité publique future : séparé des ladders de guilde, invité, sans PII (miroir PublicGuesser*).
model PublicSkullKingRank {
  id          String   @id @default(cuid())
  guestId     String   @unique
  pseudo      String
  rating      Int      @default(1000)
  bestScore   Int      @default(0)
  totalPoints Int      @default(0)
  gamesPlayed Int      @default(0)
  wins        Int      @default(0)
  updatedAt   DateTime @updatedAt

  @@index([rating, updatedAt, guestId])
}

/// Historique borné des parties publiques (purge 90 j), sans guilde ni identité réelle.
model PublicSkullKingScore {
  id         String   @id @default(cuid())
  guestId    String
  pseudo     String
  score      Int
  placement  Int
  gameMode   String   @default("CLASSIC")
  createdAt  DateTime @default(now())

  @@index([createdAt])
  @@index([guestId, createdAt])
  @@index([score])
}
```

- **Idempotence de fin de partie** : transaction unique par `matchId` (`SkullKingScore` upsert
  `@@unique([matchId, userId])`, `SkullKingMatchPlayer` upsert, incrément ladder `SkullKingRank`
  une seule fois via `finishedAt` conditionnel ou table de résultat unique) ; rejouer la
  sauvegarde ne double jamais les scores.
- **Reprise après crash** : `stateJson` + `stateVersion` écrits aux transitions de phase (et après
  chaque action si volume faible) ; au redémarrage du process `ws`, une room rejointe par un
  socket est réhydratée depuis le snapshot si `status = IN_PROGRESS` et `updatedAt` récent (TTL
  15 min), sinon `ABORTED` sans écriture ladder. Snapshot vidé à `FINISHED`/`ABORTED` (minimisation
  des données cachées).
- **Rétention / purge** : ajouter les nouvelles tables à la liste de purge de guilde
  (`src/server/guild-purge-core.ts`, comme les autres tables mini-jeux sans FK — cf.
  `docs/MAINTENANCE.md`), et prévoir purge des snapshots/matchs anciens (ex. 90 j pour
  l'historique, 30 j pour les abandons) ; `PublicSkullKingScore` purge 90 j (miroir
  `PublicGuesserScore`).
- **Ladder** : `SkullKingRank` alimenté uniquement par parties classées `isRanked` (preset
  Classique/Capitaine), jamais par les bots (un match avec bot n'est pas classé), ni par les
  variantes casual. Affichage « Général / Mensuel » comme les 3 autres jeux via requêtes sur
  `SkullKingScore.createdAt`.

### 3.6 Infra, scaling, coûts, observabilité, rollout

- **Constat infra réel** : `docker-compose.prod.yml` : `ws-prod` = **1 conteneur, limite 0,5 CPU,
  512 Mio**, `command: npm run start:ws` ; l'**adapter Redis Socket.IO est déjà câblé en prod**
  (`server.ts` L170-171) mais les **salles/managers sont en mémoire** (`BombManager`, `RecipeManager`,
  `GeoguesserManager`). Une seule réplique aujourd'hui → pas de partage d'état entre réplicas.
- **Impact Skull King** : une salle 9 joueurs ≈ quelques Ko d'état (≤ 93 cartes + historique de
  manche) ; 100 salles simultanées ≈ < 10 Mo, timers 1/phase/room. Le CPU est dominé par la
  sérialisation/JSON et les timers, pas par les règles (O(cartes)). Les **bots Amiral** sont le
  seul coût CPU notable → budget strict (cf. §2.4), calcul hors tick, désactivés si charge > seuil.
  Objectif mesuré en charge : 100 salles / 500 sockets sous 50 % CPU et < 512 Mo, p95 action < 100 ms.
- **Scaling futur (si besoin)** : l'adapter Redis diffuse déjà entre instances mais les `Map` en
  mémoire ne sont pas partagées → soit **sticky par `guildId`/`roomId`** (Caddy hash sur le query
  `guildId`, ou `@socket.io/sticky` avec le load balancer), soit **état de salle dans Redis**
  (JSON versionné + verrou optimiste), soit workers par guilde. Recommandation : rester
  **mono-réplica** pour la bêta, mesurer, puis sticky sessions si > 1 réplica ; ne pas activer
  l'adapter Redis comme s'il rendait les managers distribués (piège).
- **Stockage / assets** : cartes WebP ~2-3 Mo par version (voir §3.8) servies en statique par
  Next/Caddy avec `Cache-Control: public, max-age=31536000, immutable` et noms hashés ; pas de CDN
  payant nécessaire au départ (Cloudflare déjà dans l'écosystème pour les Workers, décision D8 si
  CDN global). Les snapshots DB restent bornés (≤ ~60 Ko/match) et purgés.
- **Observabilité** : `logger` structuré (`gameId`, `roomId` opaque, `matchId`, `phase`, `code`,
  `durationMs`), compteurs Prometheus/God si pattern existant (salles actives, actions rejetées,
  reconnexions, fins de partie, échecs de persistance), Sentry pour exceptions inattendues
  uniquement, jamais de PII ni de main de cartes dans les logs/Sentry.
- **Feature flag / maintenance** : ligne `MiniGameStatus` `gameId="skullking"` optionnelle (absence
  = actif selon le helper ; pour la bêta, créer la ligne `isEnabled=false` avec message « Ouverture
  prochaine » ou activer par guilde via le module `minigames`) ; UI God `/god/mini-games` à étendre
  (type `MiniGameId` + libellés). Rollback : couper `MiniGameStatus` (fail-closed) sans toucher au
  code ; les salles en cours reçoivent l'erreur de maintenance à la prochaine action.
- **Tests de charge** : script k6/artillery ou harnais Node (hors dépôt ou `tests/load/` selon
  convention) simulant 50/100/200 salles, 4-9 joueurs, timers courts, reconnexions ; mesurer CPU,
  RSS, p95 latence, taux d'erreur ; refuser le rollout si dépassement.

### 3.7 Frontend : choix technologique, animations 60 fps, responsive, a11y, i18n

#### Comparaison des options

| Option | Force | Limites | Poids / dette | Verdict |
|---|---|---|---|---|
| **React DOM + Motion (framer-motion v12 déjà présent) + CSS 3D/WAAPI** | Accessibilité native (boutons, focus, aria), responsive Tailwind, zéro nouvelle dépendance, transformation/opacité compositées (WAAPI/GPU), excellent pour ≤ 90 cartes DOM, `AnimatePresence`/layout animations, SSR Next 16/React 19 OK | Plafond visuel pour effets riches (particules, textures, shaders, caméra), attention aux re-renders React (utiliser refs/motion values), `filter` coûteux à éviter | Déjà installé ; bundle maîtrisé ; `motion` v15 existe mais `framer-motion` 12.43 convient (ne pas migrer pour ce lot) | **Socle obligatoire** (tout le fonctionnel + repli) |
| **CSS 3D/WAAPI seuls** | Zéro JS d'animation, très performant (compositor), flip 3D facile | Orchestration complexe (séquences, interruptions, file d'animations), timings/états à la main | 0 Ko | Utilisé **sous** Motion/DOM pour transforms 3D |
| **Canvas 2D custom** | Léger, pas de WebGL | Texte/DPR/accessibilité à gérer, pas de shaders/particules GPU, dette de moteur | ~0 Ko mais coût dev élevé | Non recommandé |
| **PixiJS v8 (WebGL2 ; WebGPU expérimental)** | Rendu 2D GPU batché, 60 fps confortable, sprites/atlas, filtres/particules, scènes riches (distribution, plis, ambiance), arbre scénique | Nouvelle dépendance (~chunk séparé), accessibilité à porter par le DOM en parallèle, gestion cycle de vie/React 19 (`ssr:false`, destroy), WebGPU pas stable en prod | `pixi.js` v8.24 observé déc. 2026 ; charger **uniquement** sur la table, en WebGL2, en `dynamic import` | **Couche « qualité haute » optionnelle** |
| **Three.js/WebGPU** | 3D réaliste | Surdimensionné pour un jeu de cartes, poids, complexité | Élevé | Non |

**Recommandation ferme : hybride en deux couches.**
1. **DOM/React + Motion + Tailwind/DA Gouache** : main du joueur, HUD, lobby, scores, modales,
   tutoriel, chat/spectateurs, `aria-live`, clavier, focus. C'est la **source d'interaction** et le
   **repli automatique** (`prefers-reduced-motion`, `data-quality="low"`, pas de WebGL2, onglet caché,
   mobile bas de gamme, ou si la mesure de bundle/perf échoue).
2. **PixiJS v8 WebGL2** (lazy chunk, `next/dynamic ssr:false`) : uniquement le **tapis de table**,
   les **sprites de cartes** (vol, flip, retournement, ramassage de pli), les **effets de Créatures**
   (Kraken/Baleine/Raie, Butin, Dernière salve), les **particules** (≤ 120) et l'ambiance. Les
   événements Pixi remontent des intentions d'UI (sélection de carte) au même format que le DOM ;
   **jamais** de règle dans le canvas. WebGPU : non retenu en prod (documentation Pixi : WebGL
   recommandé, WebGPU « faster in many cases, still maturing ») [S21].

#### Pipeline d'animation 60 fps & game feel

- **File d'événements** : le client reçoit `state` (versionné) + `events` ordonnés (ex. `CARD_PLAYED`,
  `TRICK_WON`, `KRAKEN_CONSUMED`, `SCORE_APPLIED`). Un **réducteur de scène** consomme les events
  dans l'ordre ; si un nouvel event arrive pendant une animation, on accélère/termine la précédente
  (`skipToEnd`) — l'état serveur n'attend jamais l'animation.
- **Timings cibles** (durée totale par transition ≤ 350-450 ms hors effets spéciaux, skip au clic) :
  - Distribution : 12-40 ms de décalage par carte, 220 ms de vol (ease-out cubique), 180 ms de flip.
  - Mise : compte à rebours « Yo-ho-ho » 3 battements (3 × 180 ms) puis révélation simultanée
    250 ms (fist → doigts/chiffre), `aria-live` sur les mises.
  - Carte jouée : lever 90 ms + déplacement 180 ms + pose 90 ms ; feedback sonore < 100 ms.
  - Résolution du pli : surbrillance gagnant 140 ms, ramassage 320 ms, pop de score 200 ms.
  - Effets Créatures : Kraken 650 ms (tentacules → pli aspiré), Baleine 650 ms (vague → cartes
    blanchies), Raie 550 ms, Davy Jones 500 ms, Dernière salve 450 ms — tous **skippables** et
    remplacés par un fondu en reduced-motion.
  - Fin de manche : tally 500 ms, fin de partie : podium 600 ms (pas de boucle infinie).
- **Technique 60 fps** : une seule boucle `requestAnimationFrame`/`Motion frame` avec `deltaTime`
  borné (max 50 ms) ; animations limitées à `transform`/`opacity` (composited) ; textes/numéros des
  cartes rendus en **DOM overlay** pour la netteté (ou textures pré-rendues pour Pixi) ; textures
  préchargées + atlas limité (≤ 4096²) ; pool d'objets pour particules ; `document.hidden` →
  pause complète (pas de tick en arrière-plan) ; `data-quality="low"` → pas de particules/filtres/
  grain, transitions réduites ; `prefers-reduced-motion` → fondu/instantané + aucun mouvement de
  caméra ; budget : 60 fps desktop, ≥ 30 fps mobile bas de gamme, première interaction < 2 s sur
  mobile 4G.
- **Audio Web Audio API** (pas de MP3 lourds) : synthèse de sons secs (carte posée, flip, pli gagné,
  échec de mise, Kraken, Baleine, ticking des 5 dernières secondes), gain master/mute persisté
  (localStorage), respect de `prefers-reduced-motion` et d'un réglage « sons réduits » ; aucun son
  ne bloque le jeu.
- **Game feel** : secousse brève du pli (≤ 4 px, 120 ms), tampon « Pli remporté » / « Mise ratée »
  (tokens DA), compteur de score qui monte, badge de bonus, tension sur la mise 0, pas d'animation
  infinie. Sur mobile : vibrations `navigator.vibrate` optionnelles et discrètes (jamais sans mute).

#### Responsive & accessibilité

- **390** : main en éventail/scroll horizontal snap en bas, adversaires en colonne compacte, HUD
  collant haut, cibles ≥ 44 px, pas de débordement horizontal ; **768** : 4 sièges autour de la
  table, mains en bandeaux ; **1024/1440** : table ovale, adversaires répartis, journal des plis
  latéral, HUD latéral optionnel ; `svh/dvh`, safe-area, `overflow` maîtrisé, texte des cartes
  lisible sans zoom (numéro ≥ 18 px équivalent, contraste AA).
- **Clavier** : `1-9`/flèches pour parcourir la main, `Entrée` pour jouer, `D` pour déclarer
  (Tigresse/0-14), `B` pour valider la mise, `Échap` ferme les modales, `T` rouvre le tutoriel,
  `?` aide ; focus visible, piège de focus dans les dialogs, retour du focus à la fermeture.
- **ARIA** : `role="dialog"` + `aria-modal`, `role="progressbar"` pour le chrono, `role="timer"`,
  `aria-live="polite"` pour « Pli remporté par X », « Score de la manche », « C'est à toi de
  jouer », `aria-label` sur chaque carte (« Pirate — La Marmitaine, carte spéciale ») ; les
  spectateurs ont un résumé textuel des plis.
- **i18n FR/EN** : `useI18n` / `getServerI18n` existants (`src/lib/i18n/locales/{fr,en}.ts`),
  clés `games.skullKing.*`, `games.tutorial.*` ; aucun texte en dur dans les composants ; noms de
  cartes via clés i18n (jamais gravés dans les images, voir §3.8) ; formats de nombres/pluriels
  localisés.

### 3.8 Pipeline « cartes HD sans rendu IA moche »

#### Inventaire réel des assets/données du dépôt (mesuré)

| Ressource | Chemin | Volume / contenu |
|---|---|---|
| Icônes de jeu Dofus | `public/assets/dofus/game-icons/` | 53 fichiers (couronne, coffre, kamas, dofus, drapeau, parchemin, croix, etc.), ~135 Ko |
| Icônes UI Dofus | `public/assets/dofus/icons/` | 56 fichiers, ~86 Ko |
| Icônes d'objets (sélection) | `public/assets/dofus/items/` | 34 PNG 128×128, ~479 Ko |
| Monstres (sélection) | `public/assets/dofus/monsters/` | 42 PNG ~114×112, ~469 Ko |
| Classes / rendus | `public/assets/dofus/classes/renders/` + `heads/` | 138 fichiers ~16 Mo ; ~20 classes en WebP (`*-static.webp` et `*.webp`, déclinaisons f/h) |
| Métiers / stats / modules / etc. | `public/assets/dofus/{jobs,stats,modules,map-layers,quests,ornaments,servers,vista}/` | 20 / 43 / 59 / 31 / 5 / 2 / 13 / 2 fichiers |
| Dofus légendaires (œufs) | `public/game-data/legendary/` | 17 WebP (ex. `amour-d-hels-phine.webp`) |
| Monstres (portraits) | `public/game-data/monsters/` | 63 WebP |
| Donjons (visuels) | `public/game-data/dungeons/` | 85 WebP |
| Succès / ressources | `public/game-data/achievements/` (27), `harvest-icons/` (84) | WebP/PNG |
| Illustrations originales existantes | `public/assets/illustrations/` | 15 WebP (en-têtes de modules Gouache) |
| UI Dofus | `public/assets/dofus-ui/` | 72 fichiers ~0,4 Mo |
| Données/catalogues | `src/data/` (`dofus-guild-missions.json`, `rush-sylvestre-guide.json`, etc.), Prisma `GameItem`, `DofusItem`, `Monster`, `MonsterStat`, `ClassSpellbook`, `Dungeon`, `prisma/seed-data/{dofus-items,legendary-items}.ts` | Source de noms/icônes/recettes pour les emblèmes |
| Outils présents | `sharp` 0.35.6, `playwright` 1.66.1, scripts `scripts/check-media-metadata.mjs`, `scripts/compress-images.ts`, `scripts/strip-metadata.mjs` | Pipeline image et contrôle métadonnées déjà éprouvés |

> Les 34 icônes d'objets et 42 monstres de `public/assets/dofus/` sont une **sélection**, pas le
> catalogue complet du client (les 30 211 icônes client sont hors dépôt) : ne pas promettre « toutes
> les icônes Dofus » dans le navigateur sans vérifier leur disponibilité.

#### Pipeline cible (déterministe, build-time, zéro IA)

1. **Source de vérité** : `src/lib/games/skull-king/catalog.ts` (74 cartes de base+avancées, 19
   d'extension, ids stables, clés i18n, archétype visuel, emblème optionnel). Un test vérifie les
   quantités (56/14/4/19) et l'unicité des ids.
2. **Templates SVG peints + générateur réel** (`scripts/build-skull-king-cards.mjs`, Node ESM + Sharp,
   aucune dépendance nouvelle ; `scripts/skull-king-art-map.json` = 93 entrées `id`/`family`/`rank`/
   `value`/`nameFr`/`sources`/`palette`/`variant`/`emblem`/`isExtension` + `palettes`) :
   - **direction hybride Gouache Wakfu × cartes de pirates** (Île de Moon / Bateau du Chouque) :
     palettes ancrées sur les tokens `--da-*` de `src/app/da-wakfu.css`, or terni, encre, bois patiné,
     voiles, cordages, vagues, lune ; lecture prioritaire (manche 64 px, vignette 280 px, HD 560 px) ;
   - **cartes couleur (G/Y/B/K)** : cadre épais coloré + motif de forme propre à la famille + grand
     chiffre de rang (tracés vectoriels) + **deux grands emblèmes** (Perroquet/plume vert, Coffre/pièce
     or, Carte/losange cyan, Pavillon/fanion encre) + halo coloré autour du médaillon + pips de forme
     en bas (jamais la couleur seule) ; `G/Y/B/K` couvrent les familles par luminance étalonnée
     (`encre < émeraude < cyan < or`) et par glyphes distincts (daltonisme) ;
   - **0/14 Almanax** : champ coupé en diagonale, soleil + lune + croissant, double valeur lisible en
     grand au centre et dans les deux coins ; **carte 14** : liseré or + insigne couronne ;
   - **variantes de saison** : `*07X` = cadre encre + étoile unique + étoile en fond + bandeau ;
     `*08X` = cadre or + deux étoiles + double étoile en fond + bandeau — impossible à confondre avec
     les 7/8 standards au premier coup d'œil ;
   - **figures / spéciales** : chaque type garde sa scène peinte et gagne un cadre franc (Pirates =
     arche capitaine + or/encre ; Panthère = cadre sauvage or + moitié encre/brume ; Roi des Crânes =
     noir + or + couronne + os croisés ; Sirènes = hublot bleu/cyan ; Fuites = vagues/marée ; Butin =
     coffre or ; Kraken = tentacules ; Baleine = vague blanche ; 15 joker = lune + étoiles ; Raie
     tachetée, Planche, Casier de Davy Jones, Dernière salve, Second, Mary Thorne) ;
   - **extension = famille « légendaire »** : les 19 cartes d'extension (12 `*07X/*08X/*00_14` + 7
     spéciales) portent le même liseré or à crampons + losange de crest ; le deck de base n'en a pas ;
   - **illustration** : assets locaux déjà versionnés du dépôt dans des médaillons peints ; aucun
     nouvel artwork Ankama, aucune image IA, aucun texte/nom de carte incrusté (seuls chiffres et
     glyphes vectoriels) ; WebP sans métadonnée (`sharp(...).webp()` par défaut, jamais
     `.withMetadata`) ;
   - **formats / poids** : 93 cartes × 3 tailles (560×870, 420×653, 280×435) + dos ×3 + plateau
     desktop/mobile ; manifest `public/assets/games/skull-king/cards/v1/manifest.json` (hash court
     recalculé sur les 284 WebP). Poids mesuré ≈ 6,8 Mo (dont ≈ 1,3 Mo en 280, 2,3 Mo en 420,
     3,5 Mo en 560), plafonds de test : 60/35/20 Ko par carte, ≤ 10 Mo au total.
3. **Commandes du générateur (rebranding rapide)** :
   ```bash
   node scripts/build-skull-king-cards.mjs --validate        # mapping : 93 ids, palettes, variantes, emblèmes, sources
   node scripts/build-skull-king-cards.mjs                   # build complet déterministe (même hash à chaque run)
   node scripts/build-skull-king-cards.mjs --only B07,P_ROSIE
   node scripts/build-skull-king-cards.mjs --only family:Y  # ou variant:season7 / palette:emeraude
   node scripts/build-skull-king-cards.mjs --only variant:season7 --dry-run
   node scripts/build-skull-king-cards.mjs --only B07 --preview src/temp/planche.html
   node scripts/build-skull-king-cards.mjs --preview src/temp/planche.html --preview-size 560
   ```
   - `--only <ids|family:XXX|variant:xxx|palette:xxx>` (virgules ou répété) ne régénère que les cartes
     ciblées × 3 tailles en quelques secondes, sans toucher au dos, au plateau ni aux autres fichiers ;
     le `manifest.json` est mis à jour pour les cartes ciblées **et** re-haché sur l'ensemble des 284
     fichiers présents (échoue explicitement si un fichier manque, si le manifest est absent, ou si une
     carte non ciblée a été modifiée dans le mapping) ;
   - `--preview <chemin>` / `--sheet <chemin>` écrit une planche HTML de contrôle groupée par famille
     (G/Y/B/K/P/X) : image 280 ou 560 px (`--preview-size`), miniature 64 px, id, nom, famille/palette/
     variante/emblème, badges (Légendaire, Saison 7/8, Almanax, Carte 14, Pirate, Spéciale) ; ouvrir
     le fichier dans un navigateur (écrire hors dépôt suivi, p. ex. `src/temp/` ignoré par git ; aucun
     aperçu n'est committé) ;
   - `--validate` valide sans écrire (exécuté aussi au démarrage de tout build, erreurs préfixées par
     l'id de la carte) ; `--dry-run` affiche la sélection sans écrire ; `--out <dossier>` surcharge le
     dossier cartes (tests/isolément) ; le comportement par défaut reste le build complet déterministe.
4. **Rebrandir une carte (rapide et sûr)** :
   1. éditer **sa** entrée dans `scripts/skull-king-art-map.json` (`sources`, `palette`, `variant`,
      `emblem`, `isExtension` ; ne pas changer l'`id` sans version d'assets) ;
   2. `node scripts/build-skull-king-cards.mjs --only <ID> --preview src/temp/planche.html` puis
      contrôler la planche (280/560 + miniature 64 px) ;
   3. `node scripts/build-skull-king-cards.mjs` (build complet + manifest, vérifie d'ailleurs le hash
      déterministe) ;
   4. `node scripts/check-media-metadata.mjs` puis
      `node node_modules/vitest/vitest.mjs run tests/unit/skull-king-cards.test.ts tests/unit/skull-king-card-art.test.ts` ;
   5. committer la map + les WebP régénérés (aucun fichier de `src/temp/`).
5. **Rebrandir un type de carte** : ajuster la palette dans `palettes` (tokens
   `paper/wash/accent/bright/dark/ink/rim`, teintes mates sans violet/magenta), le template
   (`renderColorCard` + `boldColorFrame`/`shapeMark`/`familyPips`/`seasonSash`/`sunMoonBadge` pour les
   couleurs, `renderPirateCard`, `renderSkullKingCard`, `renderMermaidCard`, `renderEscapeCard`,
   `renderKrakenCard`, `renderWhaleCard`, `renderLootCard`, `renderWild15Card`, etc. pour les
   spéciales), le marqueur (`renderLegendaryOverlay` pour l'extension, `FAMILY_STYLES`/
   `VARIANT_MARKERS` dans `describeCardArt`), puis rebuild complet + tests. En cas de rupture de contrat
   (ids, tailles ou nommage), créer `cards/v2` et mettre à jour `protocol.ts` (`SKULL_KING_CARDS_BASE`).
6. **Chargement runtime** : précharger le dos + les cartes de la main (≤ 10) et les 70/74/93
   vignettes progressivement (`fetchpriority`/preload limité) ; pour Pixi, charger un **atlas par
   famille** (4 couleurs + spéciales + extension) ou des textures individuelles avec cache
   `immutable` ; éviter de bloquer la première interaction sur les 93 cartes.
7. **Droits** : dépôt public ; les assets Dofus déjà versionnés sont utilisés selon la règle du
   projet (skill `illustrations-gouache` : utilisables tels quels), mais **aucune nouvelle image
   Ankama** n'est créée/copiée/générée par IA ; pour la diffusion publique/commerciale, faire
   valider la mention légale et privilégier 100 % de visuels originaux (templates + illustrations
   Gouache) avec emblèmes Dofus optionnels désactivables (config `assetsTheme: "original"`).

### 3.9 Bots, tutoriel, spectateur, tournoi

- **Bots** : même moteur pur, RNG injecté, aucun accès privilégié (ils reçoivent leur vue filtrée
  comme un humain) ; latence simulée 400-800 ms ; ne remplissent jamais le ladder ; affichés avec
  un badge « bot » ; en mode Découverte, 2 bots Capitaine/Mousse.
- **Spectateur** : vue publique identique (aucune main), rejoignable par roomId, badge nombre de
  spectateurs, chat désactivé (hors périmètre), rate limit propre, ne peut jamais agir. Le
  spectateur voit les mises après révélation et les plis joués, jamais les mains restantes.
- **Tournoi / saison** : méta au-dessus des matchs classés (cf. §2.4) ; pas de code de tournoi dans
  le moteur ; classement interne par guilde (`SkullKingRank`) + option « Saison » plus tard.

---

## 4. Volet transversal : harmonisation UI des 4 mini-jeux + tutoriel immersif

### 4.1 État des lieux mesuré (écarts concrets)

| Constat | Preuve dans le dépôt |
|---|---|
| **L'Arène est un composant monolithique** avec 3 cartes de jeu codées en dur, des onglets de Panthéon limités à 3 jeux, et une liste de salons qui ne fusionne que Guesser + Bomb (l'Atelier n'est pas dans la liste des salons de l'Arène) | `src/components/worldmap/interactive-map-v2.tsx` : Arène L3008-3370, `data-block="ocre"` L3009, salons L3052-3122, cartes L3129-3251, onglets classement L3263-3293 ; ajouter Skull King impose de retoucher ce fichier de ~264 Ko |
| **Trois shells visuels différents** : l'Arène est dans `MapViewer`/`interactive-map-v2` (onglet `games`), Bomb a sa propre page avec un conteneur fixe et arrondi (`rounded-b-3xl`), l'Atelier une page + header `da-atelier-header`, le Guesser public un `da-portal da-map-page da-worldmap-landing da-guesser-landing` | `src/app/dashboard/[guildId]/mini-jeux/sigil-bomb/page.tsx` L29-39 ; `src/components/atelier/AtelierKerubimGame.tsx` L379-408, L897-898 ; `src/app/sigil-guesser/_components/PublicGuesserClient.tsx` L548-559 ; `src/app/dashboard/[guildId]/mini-jeux/page.tsx` L42-75 |
| **CSS éclaté en 3 préfixes** (≈ 374 occurrences `da-minijeux-`, 104 `da-atelier-`, 101 `da-guesser-` dans `src/app/da-wakfu.css`), avec boutons/chips/panneaux/dialogs dupliqués ou divergents ; Bomb utilise `da-minijeux-dialog`, l'Atelier n'a pas de dialog de tutoriel, le Guesser public utilise `da-guesser-panel`/`da-worldmap-*` | `src/app/da-wakfu.css` (L5543+, L7041+, L7581+ pour `da-minijeux-*` ; préfixes `da-atelier-*`, `da-guesser-*`) |
| **Tutoriels disparates / absents** : Bomb a une modale « Comment jouer ? » statique en 5 cartes (grille non séquentielle, pas de scénario, pas de mémorisation, pas de réouverture scénarisée), l'Atelier n'a **aucun** tutoriel ni bouton d'aide, le Guesser public n'a qu'un texte d'intro, l'Arène n'ouvre rien avant d'entrer dans un jeu | `src/components/bomb/BombGame.tsx` L1878-1931 (tutoriel), L913-918 (bouton aide) ; `AtelierKerubimGame.tsx` (aucune occurrence tutor/help/dialog) ; `PublicGuesserClient.tsx` (pas de tutoriel) |
| **Modale maison dupliquée** : `GameModal` (role dialog, piège à focus, Échap) est locale à Bomb ; Radix Dialog est déjà utilisé ailleurs mais les jeux ne partagent pas le composant | `src/components/bomb/BombGame.tsx` L80-161 |
| **HUD non partagé** : GeoguesserHUD est spécifique au Guesser ; Bomb a son HUD inline ; l'Atelier a ses chips ; Skull King devrait recoder round/timer/score/spectateurs | `src/components/worldmap/GeoguesserHUD.tsx` L59-158 ; `BombGame.tsx` L929+ ; `AtelierKerubimGame.tsx` L386-396 |
| **Audio / timers / reduced-motion disparates** : seul Bomb a `useBombSounds` et un son ; Atelier/Guesser n'ont pas de socle audio commun ; chacun gère son propre reduced-motion | `src/components/bomb/useBombSounds.ts`, `BombGame.tsx` L36/L295 ; `AtelierKerubimGame.tsx` L22 ; `PublicGuesserClient.tsx` L20 |
| **Le tour de module `minijeu` est pauvre et périmé** : 3 étapes statiques qui ne mentionnent que Guesser & Bomb (« GéoGuessr ou Bombe »), ni Atelier ni Skull King, et il ne fait qu'pointer vers l'Arène — pas de tutoriel par jeu | `src/components/tour/tour-provider.tsx` L1091-1110 ; `ModuleTourReplayButton` `minijeu` → doc `mini-jeux` ; `mini-jeux/page.tsx` L54 |
| **i18n** : les libellés des mini-jeux sont majoritairement en français en dur ; le socle i18n FR/EN existe déjà (`src/lib/i18n/locales/{fr,en}.ts`, `useI18n`, `getServerI18n`) mais n'est pas utilisé dans ces écrans | `BombGame.tsx`, `AtelierKerubimGame.tsx`, `PublicGuesserClient.tsx`, `interactive-map-v2.tsx` |

### 4.2 Socle commun cible

Créer `src/components/games/shell/` (ou `src/components/mini-games/`) — **à consommer par les 4
jeux** sans réécrire leur logique :

| Composant / hook | Rôle | Notes DA / a11y |
|---|---|---|
| `MiniGameShell` | Conteneur plein écran immersif, `data-da="wakfu"`, `data-block` (`emeraude`/`cauchemar`/`ocre`), `data-quality`, header/board/hud/overlay slots, safe-area | remplace les wrappers ad hoc (`fixed top-[64px]…`, `h-[calc(100dvh-6rem)]`) ; un seul grain par surface |
| `MiniGameHeader` | Kicker, titre, sous-titre, retour, actions (dont bouton **Aide/Tutoriel**), badge maintenance | réutilise `UnifiedModuleHeader`/tokens DA ; `data-tour` conservés |
| `MiniGameHud` | Manche, timer linéaire `endsAt`, score, tours, statut, joueurs/spectateurs, chips | remplace `GeoguesserHUD` + HUD inline ; `role=progressbar`, `aria-live` |
| `MiniGamePanel`, `MiniGameChip`, `MiniGameButton`, `MiniGameIconButton` | Primitives DA unifiées (variantes main/ok/danger/ghost, tailles, `data-tone`) | tokens `--da-*` uniquement, cibles ≥ 44 px, focus visible |
| `MiniGameDialog` | Dialog accessible (Radix Dialog existant ou extraction du `GameModal` de Bomb), backdrop `da-modal-scrim`, focus trap, Échap, retour focus, tailles | remplace `da-minijeux-dialog` / dialogs locaux |
| `MiniGameLobby` | Code de salon, lien de partage/copie, liste joueurs, hôte (couronne), prêt, réglages validés Zod, spectateurs | mutualise Bomb/Atelier/Guesser public/Skull King |
| `MiniGameResult` | Fin de partie : classement, scores par manche, rejouer, retour | réutilisable Guesser/Bomb/Atelier/Skull King |
| `MiniGameLadder` | Panthéon : onglets jeux/période, podium/lignes, états vides | remplace les blocs codés en dur de l'Arène ; variante publique séparée |
| `MiniGameCard` / `GameCardRegistry` | Registre des jeux de l'Arène (id, titre, tagline, description, icône, statut maintenance, action principale, lien tutoriel) | supprime le codage en dur de 3 cartes ; ajouter Skull King = 1 entrée |
| `useMiniGameAudio` | Web Audio API partagé (mute persistant, sons secs, volumes), généralisation de `useBombSounds` | coupé par mute/réglage ; aucun asset lourd |
| `useServerTimer(endsAt)` | Compte à rebours dérivé de l'horloge serveur, pas de `setInterval` par joueur | `document.hidden` coupe les ticks |
| `useRoomSocket` (si utile) | Connexion, reconnexion, `sync:request`, gestion roomId/spectate | ne remplace pas les managers existants dans ce lot |
| Tokens/CSS | Consolider les styles communs sous une grammaire `da-mg-*` (ou réutiliser `da-minijeux-*` comme socle) ; migrer progressivement Atelier/Guesser en **alias** sans casser l'existant | zéro hex en dur dans les TSX ; verrou `tests/unit/da-wakfu.test.ts` + contrastes 6 combinaisons |

**Migration progressive** (pas de big-bang) : extraire le socle → migrer **Bomb** (pilote, il a déjà
dialog/tutoriel/audio) → migrer **Atelier** → migrer **Guesser interne + public** (garder les
classes publiques fonctionnelles) → basculer l'**Arène** sur `GameCardRegistry` + `MiniGameLadder`
(4 jeux, salons Atelier inclus ou lien vers sa page) → intégrer **Skull King**.

### 4.3 `MiniGameTutorial` — moteur de tutoriel immersif réutilisable

- **Contenu déclaratif** par jeu dans `src/lib/games/tutorials/{guesser,bomb,atelier,skull-king}.ts` :
  ```ts
  type TutorialStep = {
    id: string;
    kind: "narrative" | "interactive" | "tip";
    titleKey: string; bodyKey: string; // i18n FR/EN
    art?: "scene-guesser" | "scene-bomb" | ...; // illustration/asset original ou emoji interdit
    demo?: "skull-trick-demo" | "bomb-syllable-demo" | ...; // micro-scène interactive sans enjeu
    tipKey?: string;
  };
  type TutorialDeck = {
    gameId: "guesser" | "bomb" | "atelier" | "skullking";
    version: number; // incrémenter pour reproposer
    estimatedSeconds: number;
    steps: TutorialStep[];
  };
  ```
- **Composant** `src/components/games/tutorial/MiniGameTutorial.tsx` :
  - plein écran ou drawer scénarisé (DA Gouache : écriteau, planche, voile de lisibilité) ;
  - étapes séquentielles avec **progression** (points/barre, `Étape 2/6`), `Précédent`/`Suivant`/
    `Passer`, dernière étape `C'est parti` ; **réouvrable** à tout moment via le bouton `?` du
    `MiniGameHeader` et depuis la carte du jeu dans l'Arène (« Comment jouer ») ;
  - **micro-scènes interactives** (Skull King : mini-pli à 3 cartes où l'on choisit la carte
    gagnante ; Bomb : trouver un mot contenant une syllabe ; Atelier : désigner l'ingrédient
    manquant ; Guesser : placer un repère sur un fragment) — feedback immédiat, aucune écriture
    serveur, `aria-live` sur le résultat ; si la démo est trop coûteuse, fallback illustration
    légendée ;
  - **accessibilité** : `role="dialog"`, `aria-modal`, titre/description, piège de focus, `Échap`
    = fermer (pas de blocage), flèches ←/→ = navigation, `Entrée` = suivant, focus initial sur le
    titre ou le bouton principal, retour du focus au bouton d'ouverture ; `aria-live="polite"` sur
    le changement d'étape ; contrastes AA ; aucun contenu critique uniquement en image ;
  - **mouvement** : transitions coupées par `prefers-reduced-motion` ; `data-quality="low"` coupe
    grain/particules ; pas de vidéo autoplay ;
  - **mémorisation par joueur** : clé `localStorage` versionnée
    `sigilos:mg-tutorial:v1:<gameId>:<userId>` (ou identifiant local si invité public, jamais de
    PII en clair hors clé locale) → `{ seenVersion, completedAt, skippedAt }` ; ouverture
    automatique uniquement si `seenVersion < deck.version` (et jamais pendant une partie en cours,
    sauf bouton `?`) ; bouton « Revoir le tutoriel » ; mode invité public : clé `guest:<guestId>`
    ou localStorage local ; fallback silencieux si `localStorage` indisponible (pas de crash, pas
    de blocage). Pas de nouvelle table DB pour ce lot (option serveur plus tard si sync multi-appareils).
  - **lien avec le tour de module** : mettre à jour `MINIJEU_STEPS` (4 jeux) pour renvoyer vers les
    tutoriels par jeu via une action « Aide » ; le tour de module reste le parcours de la page
    Arène (2-3 étapes), le tutoriel immersif = par jeu.

### 4.4 Contenus de tutoriel pour les 4 jeux (scénarisation proposée)

| Jeu | Étapes (6 max) | Scène / interaction | Durée |
|---|---|---|---|
| **Sigil-Guesser** (interne + public) | 1. « Le Zaap t'a égaré » (but) · 2. « Lis le fragment » (indices visuels) · 3. « Place ton repère sur la carte » (monde + clic) · 4. « Valide et découvre la distance » · 5. « Enchaîne les manches » (score/temps) · 6. « Salons, amis, Panthéon » | mini-carte schématique avec repère à poser (démo), puis aperçu du panneau de score | 45-60 s |
| **Sigil-Bomb** | 1. « La syllabe imposée » · 2. « Tape un mot Dofus qui la contient » (démo input) · 3. « La mèche se transmet » (temps restant) · 4. « Vies, série et alphabet » · 5. « Mort subite & solo » | démo : syllabe + 2 mots candidats, l'un valide surligné ; compte à rebours animé coupé en reduced-motion | 45-60 s |
| **L'Atelier de Kerubim** | 1. « La recette mystère » · 2. « Repère les ingrédients connus » · 3. « Choisis l'ingrédient manquant » (démo) · 4. « Plusieurs propositions, une seule vérité » · 5. « Score, temps et Panthéon » | démo : 4 ingrédients avec 1 masqué, 5 options, feedback | 45-60 s |
| **Le Roi des Crânes (Skull King)** | 1. « Annonce exactement tes plis » (mise) · 2. « Couleurs, atout noir, 14 » · 3. « Les personnages : Fuite < Pirate < Sirène > Roi des Crânes… » (schéma du cycle) · 4. « Mini-pli interactif : qui gagne ? » · 5. « Mise 0 et score » (20/pli, −10/écart, 0 = 10×cartes) · 6. « Bonus & cartes avancées » (Kraken, Baleine, Butin, pouvoirs) · 7. « Options & prêt à jouer » | mini-pli interactif 3 cartes (Pirate / Sirène / Skull King), choix du gagnant, explication ; mini-calcul de score ; badge « classique » vs « Rascal » | 75-100 s |

Les scènes sont **illustrées par des visuels Gouache originaux légers** (PNG/WebP sans métadonnées)
ou des composants SVG/CSS ; **aucune image IA**, aucun artwork Ankama ; textes en i18n FR/EN.

### 4.5 Lot transversal « Harmonisation UI & tutoriels » — découpage

| Sous-lot | Contenu | Critères d'acceptation / tests |
|---|---|---|
| **H-1 Socle** | `MiniGameShell/Header/Hud/Panel/Chip/Button/Dialog/Lobby/Result/Ladder`, `useMiniGameAudio`, `useServerTimer`, `GameCardRegistry` ; styles communs + alias ; migration **Bomb** pilote | `tsc`, `lint`, tests composants (dialog focus trap/Échap/retour focus, timer `endsAt`, audio mute), `da-wakfu.test.ts` vert, captures 390/768/1024/1440 clair/sombre Bomb avant/après sans régression, 0 scroll horizontal, 0 erreur console |
| **H-2 Tutoriel** | Moteur `MiniGameTutorial` + 4 decks de contenu (Guesser, Bomb, Atelier, Skull King) + persistance localStorage + bouton `?` + intégration `MINIJEU_STEPS` | tests unitaires : navigation clavier/flèches/Échap, focus trap, `aria-live`, contenu FR/EN complet, persistance par joueur/version, reduced-motion coupe les transitions ; test visuel 390/1440 ; aucune régression des jeux |
| **H-3 Migration Atelier** | Shell/Header/HUD/Dialog/Lobby/Result + tutoriel Atelier + i18n | mêmes contrôles + partie réelle 2 joueurs testée ; `AtelierScore`/ladder inchangés |
| **H-4 Guesser interne + public** | Shell/HUD/Lobby/Result/Ladder réutilisés là où c'est pertinent ; garder la page publique et ses classes ; tutoriel Guesser (interne + public) ; accessibilité | non-régression publique (rooms solo/multi/invité), `PublicGuesser*` intact, contrastes AA, captures |
| **H-5 Arène & Panthéon** | Registre `GameCardRegistry` (4 jeux), cartes dynamiques, salons des 4 jeux (ou liens vers pages), Panthéon 4 onglets + période, tutoriels depuis les cartes, libellés « Skull King » (si activé) | tests registre (4 jeux, maintenance par jeu), captures Arène 4 largeurs, plus de code en dur par jeu (test/grep), `interactive-map-v2.tsx` allégé (extraction composant Arène) |

---

## 5. Sécurité — checklist de revue (à joindre à chaque PR)

- [ ] Auth WS / session sur chaque event (`socket.data.userId`), invité public seulement si activé
      et scoping `public:` séparé ; `guildId` résolu serveur (`resolveGameIdentity`) ; aucune
      identité de payload.
- [ ] RBAC hôte/config/start/rematch dans l'action serveur ; salle isolée par `guildId` ; cible
      vérifiée avant écriture DB (match appartient à la guilde, joueur appartient au match).
- [ ] Zod `.strict()` borné sur chaque event (longueurs, enums, `cardId` allowlist, entiers bornés,
      `actionId` format) ; rejet propre sans détail.
- [ ] Fail-closed : Redis/DB en panne → refus (rate limit, maintenance, persistance) ; pas de
      catch silencieux qui laisse jouer.
- [ ] Aucun secret/clé/URL signée dans l'état ; aucun tirage/seed/deck/mains adverses dans les
      payloads ; `viewFor` testé par sérialisation.
- [ ] Mélange `crypto.randomInt` serveur ; pas de `Math.random` dans le moteur ; score/validité
      calculés serveur uniquement.
- [ ] Garde d'état (`expectedVersion`) + idempotence (`actionId`, `@@unique([matchId,userId])`,
      `finishedAt` conditionnel) ; pas de double crédit ladder.
- [ ] Rate limit sur toutes les mutations (Redis fail-closed, clé userId/acteur) ; plafond de
      salles/joueurs/payloads ; timers `.unref()` et nettoyage rooms vides.
- [ ] `logger` uniquement, sans PII (pas de snowflake, email, pseudo dans les logs d'erreur) ;
      pas de main de cartes dans les logs/Sentry.
- [ ] Migrations additives uniquement (après accord user) ; purge guilde des nouvelles tables ;
      rétention des snapshots/historiques ; `prisma generate` + redémarrage `dev`.
- [ ] Tests : payload/action forgés, hors tour, carte illégale, double action, maintenance, rate
      limit, spectateur, guilde étrangère, fuite de vue, reprise crash, purge.

---

## 6. Découpage en lots / PR (critères d'acceptation et tests)

Ordre recommandé (chaque lot = 1 branche depuis `dev`, 1 PR vers `dev`, tests verts, `tsc`, `lint`,
revue `reviewer`, docs `ROADMAP`/`activeContext` mis à jour dans la PR le cas échéant). Les lots
**L0 → L8** concernent la guilde interne ; **L9** est la portabilité publique ultérieure.

| Lot | Contenu | Critères d'acceptation / tests |
|---|---|---|
| **L0** (ce document) | Étude + plan uniquement | `git status` propre, aucun fichier hors `docs/plans/PLAN-SKULL-KING.md`, aucun code/schema, commit FR, pas de push |
| **L1 — Harmonisation UI & tutoriels** | Sous-lots H-1 → H-5 (§4.5) ; peut précéder Skull King ou être mené en parallèle | Tests socle/tutoriel/clavier/aria/persistance ; captures 4 largeurs × clair/sombre ; `da-wakfu.test.ts` ; zéro régression Guesser/Bomb/Atelier ; Arène pilotée par registre |
| **L2 — Catalogue + moteur de base (70) + tests** | `src/lib/games/skull-king/{catalog,deck,rng,types,reducer,legal-moves,resolve-trick,scoring,view}` ; règles de base §1.2-1.9 (hors avancées/extension) ; presets Classique/Découverte ; tests exhaustifs | 100 % des cas du tableau §1.10 couverts par tests nommés ; tests de deck (70/56/14), hiérarchie, couleur demandée/atout, Fuites, Tigresse, cycle Pirate/Sirène/Skull King, scores classique + Rascal + Cannonball, 2 joueurs fantôme, 3-9 joueurs/distribution, tours, invariants de conservation, simulation 10 000 parties aléatoires sans crash/invariant faux ; `Math.random` interdit (test grep/AST) ; couverture > 95 % du moteur |
| **L3 — Avancées + Extension Pack (moteur)** | Kraken, Baleine, Butin, pouvoirs des 5 pirates, 19 cartes 2025, toutes interactions §1.7-1.8 ; flags de config ; validation Zod des configs de variantes | Tests de chaque carte + combinaisons critiques (Kraken/Baleine ordre, Davy Jones, Raie, Dernière salve, Mary Thorne, Second, Supplice, 0/14, 15 joker, 7/8) ; tests de non-régression base ; simulations avec/sans extensions ; `ruleVersion` |
| **L4 — Cartes HD build-time** | `catalog` + templates Gouache + `scripts/build-skull-king-cards.ts` + `public/assets/games/skull-king/cards/v1/*` + manifest + tests | 74/74 (ou 93/93 avec extension) fichiers WebP valides, poids cibles, `manifest.json` cohérent, `node scripts/check-media-metadata.mjs` 0 métadonnée, build déterministe (même hash sur 2 runs), revue visuelle planche contact, aucun texte FR/EN gravé, aucune image IA |
| **L5 — Serveur Socket.IO autoritaire** | `SkullKingManager`/`SkullKingRoom`, événements §3.3, identité, rate limit, maintenance, timers `endsAt`, vues filtrées, spectateur, idempotence en mémoire, bots Mousse/Capitaine | Tests serveur (identité guilde, salle étrangère, payload forgé, hors tour, carte illégale, maintenance, rate limit, fuite de payload, spectateur muet, reconnexion, timeout, double action) ; test de charge préliminaire 20 salles ; ajout `MINI_GAME_IDS.SKULLKING` + God |
| **L6 — Persistance Prisma additive + ladder + reprise** | Accord user obligatoire ; migration additive (`SkullKingMatch`, `SkullKingMatchPlayer`, `SkullKingRank`, `SkullKingScore`, `Public*` plus tard ou dans L9) ; snapshot/reprise ; fin de partie idempotente ; purge guilde ; stats/ladder Panthéon | `prisma migrate deploy` local + `generate` + redémarrage dev (procédure skill `prisma-change`) ; tests : reprise après kill process simulé, double fin de partie, purge guilde, isolation guilde, pas de PII ; `guild-purge-core` mis à jour |
| **L7 — Frontend plateau, animations, tutoriel Skull King** | `src/components/games/skull-king/**` ; hybride DOM/Motion + PixiJS v8 WebGL2 lazy + repli ; HUD/lobby/score/modal via socle L1 ; tutoriel immersif deck Skull King ; i18n FR/EN ; clavier/aria ; 390/768/1024/1440 ; intégration Arène/Panthéon | Tests composants (états de phase, clavier, focus, aria-live, reduced-motion, `data-quality=low`, repli sans WebGL) ; Playwright 4 largeurs × 2 thèmes × 2 qualités, 0 scroll horizontal, 0 erreur console ; première interaction < 2 s (profil 4G simulé) ; tuto réouvrable et mémorisé ; `da-wakfu.test.ts` vert ; preuve animations (captures/vidéo/GIF hors dépôt) |
| **L8 — Variantes SigilOS + modes** | Contrat de guilde, Série de sève, Reliques, Météo des Songes, Sabotage de sève, mode Tournoi/Saison, bots Amiral, mode Découverte finalisé, spectateur avancé ; presets verrouillés ; équilibrage | Tests unitaires de chaque variante + simulations d'équilibrage (variance, winrate par siège, durée estimée) ; variantes désactivées en ladder ; Zod strict ; UI de config claire ; doc utilisateur (base `DocPage` hors dépôt, via `src/temp/docs/` — pas de HTML dans `docs/`) |
| **L9 — Bêta interne + durcissement** | Feature flag `MiniGameStatus` (off puis on), rollout guilde pilote, observabilité, tests de charge complets, corrections, tutoriels peaufinés, doc `ROADMAP`/`activeContext` | 100 salles / 500 sockets sous budget 0,5 CPU / 512 Mo (mesuré) ; p95 action < 100 ms ; Sentry propre ; rollback maintenance testé ; retours bêta traités ; `npm run test:run` complet vert |
| **L10 — Portabilité publique (plus tard)** | Compte invité (cookie signé façon `sigil-guesser`), salles publiques, classement public séparé (`PublicSkullKingRank/Score`), purge 90 j, modération pseudo, SEO/landing dédiée si décidé, feature flag séparé | Scope `public:` sans `guildId`, aucune écriture ladder de guilde, rate limit invité, purge, tests de sécurité publics ; décision produit/SEO séparée (skill `seo`) |

---

## 7. Risques & questions ouvertes à trancher par le user

| # | Question / risque | Proposition par défaut | Impact si non tranché |
|---|---|---|---|
| 1 | **Nom et habillage** : « Le Roi des Crânes » vs « Le Chouque » (Île de Moon, §2.6) vs noms officiels Skull King / Pirates ; dosage Dofus ; nom public original | **Tranché le 31/12/2026** : **« Le Chouque — Skull King à la sauce SigilOS »** (titre court « Le Chouque ») + table de correspondance du catalogue appliquée en C1/C3 (§2.6.5) ; repli public « Le Butin de Moon » toujours à valider en C4 | Textes/i18n, cartes, communication, droits |
| 2 | **Extensions par défaut** : faut-il activer les cartes avancées et l'Extension Pack dès l'ouverture ? | Preset **Classique 70** par défaut ; avancées et Extension en options claires ; pas de variantes SigilOS en ladder | Équilibrage, complexité, onboarding |
| 3 | **Score par défaut** : classique vs Rascal | **Classique** par défaut ; Rascal + Cannonball en option de salle | Classement, tutoriel |
| 4 | **Règles ambiguës** listées §1.10 (0/14, 15 joker, Fuite→personnage, Raie, Davy Jones, bonus 40/50, Butin+Kraken/Whale, ordre Dernière salve, etc.) | Décisions proposées en colonne « Décision proposée » ; à valider en bloc ou point par point | Moteur de règles, tests, litiges joueurs |
| 5 | **Accord migration Prisma** (nouvelles tables) et convention `guildId` (discordGuildId comme les autres mini-jeux) | Migration additive en L6, après validation explicite | Persistance/ladder bloqués |
| 6 | **Techno UI** : ajout de `pixi.js` (~chunk séparé) acceptable, ou rester 100 % DOM/Motion ? | Hybride avec repli DOM/Motion ; si refus de dépendance : Phase 1 DOM/Motion puis décider sur mesure | Plafond visuel vs dette/bundle |
| 7 | **Droits & assets** : usage des icônes/rendus Dofus locaux dans les cartes pour la guilde interne, et stratégie 100 % original pour le public | Interne : emblèmes locaux discrets + templates originaux ; public : visuels originaux uniquement (option) + validation juridique | Pipeline cartes, risque légal |
| 8 | **Classement** : Elo/GLICKO-2 ou points de saison ? départage des égalités ? | Points de saison simples + Elo optionnel en L8 ; égalité partagée par défaut | Ladder, tournois |
| 9 | **Bots / spectateurs** : autorisés en ranked/saison ? jusqu'à combien de bots ? | Bots jamais classés ; spectateurs oui ; max 3 bots par salle casual | Matchmaking, intégrité ladder |
| 10 | **Rôles des modes** : mode Découverte (5 manches) vs tuto seul ; tournoi dès la bêta ou plus tard ? | Découverte + tuto dès L2/L7 ; tournoi/saison en L8 | Priorisation |
| 11 | **Harmonisation UI** : mener L1 avant Skull King ou en parallèle ? | **L1 (socle + tutoriel) d'abord ou en parallèle de L2-L4**, puis L7 branche Skull King sur le socle | Effort UI, cohérence |
| 12 | **Public** : ouverture publique après la bêta guilde ? conditions (compte invité, classement séparé, modération, âge, mentions) | L10 après L9 validé ; réutiliser le modèle Sigil-Guesser public | Planning, charge serveur |
| 13 | **Périmètre du lot de ce document** | Aucun code maintenant ; ce document seul | — |

---

## 8. Bibliographie des sources

> Consultées les 30/12/2026. Les sources primaires (éditeur) priment ; les sources secondaires
> servent à recouper. Les divergences sont signalées dans le texte.

### Sources officielles éditeur
- [S1] Grandpa Beck's Games — Skull King (règles, téléchargements EN/FR/IT/ES, lien BGA) : https://www.grandpabecksgames.com/pages/skull-king
- [S2] Rulebook officiel FR (HeyZine 2026, PDF) : https://heyzine.com/flip-book/90f025f272.html · https://cdnm.heyzine.com/flip-book/pdf/90f025f27256224a4b83d1b75b4a40b902dc0fb9.pdf
- [S3] Rulebook officiel EN 2024 (HeyZine / PDF, transcription RulesPal) : https://heyzine.com/flip-book/46b5bd7166.html · https://cdnm.heyzine.com/flip-book/pdf/46b5bd7166a9f579404e175e4990c9d415b4aac7.pdf
- [S4] Grandpa Beck's Games — Skull King Expansion (page produit, nouveaux pirates/cartes, FAQ) : https://www.grandpabecksgames.com/pages/skull-king-expansion
- [S5] Rulebook officiel Extension Pack (PDF) : https://cdn.shopify.com/s/files/1/0565/3230/4053/files/Skull_King_Expansion_Rulebook_Web.pdf?v=1753214318
- [S6] FAQ officielle Grandpa Beck's Games (Kraken/Baleine, Butin, Tigresse du fantôme, etc.) : https://www.grandpabecksgames.com/pages/faq-grandpa-becks
- [S19] Règles FR Extension Pack (Philibert, PDF) : https://www.philibertnet.com/en/product/attachment/7156 · Règles FR 2022 : https://media.play-in.com/pdf/rules_games/skull_king_regles_fr.pdf

### Transcriptions et FAQs tierces recoupées
- [S7] RulesPal — Skull King Rulebook (transcription 2024) : https://www.rulespal.com/skull-king/rulebook
- [S8] RulesPal — Skull King: Expansion Pack Rulebook : https://www.rulespal.com/skull-king-expansion-pack/rulebook
- [S9] RulesPal — Skull King FAQ (49 questions, rulings éditeur/communauté, ex. `capture-bonus-order-of-play`, `loot-cards-bonus-in-one-trick`, `harry-and-rascal-after-final-trick`, `white-whale-and-kraken-same-trick`, `white-whale-played-mid-trick-suit`, `white-whale-special-cards-only-leader`, `davy-jones-walk-the-plank-white-whale-trick`, etc.) : https://www.rulespal.com/skull-king/faq
- [S10] BoardGameArena — Gamehelp Skull King (doc joueurs, 70/74 cartes, pouvoirs, score) : https://en.boardgamearena.com/doc/Gamehelpskullking
- [S11] BoardGameArena — fiche Skull King (3-8 joueurs, 18 min) : https://en.boardgamearena.com/gamepanel?game=skullking
- [S12] BoardGameArena — forum « BIG UPDATE: EXPANSION » (10-11/12/2026, alpha Friendly Mode, Davy Jones + 3 Créatures) : https://forum.boardgamearena.com/viewtopic.php?t=52817 · https://forum.boardgamearena.com/viewtopic.php?p=234606
- [S13] BoardGameGeek — Skull King (150145), versions, wiki moreinfo/thing:333201, Skull King: Expansion Pack (449808) : https://boardgamegeek.com/boardgame/150145/skull-king · https://boardgamegeek.com/boardgame/150145/skull-king/versions · https://boardgamegeek.com/wiki/page/thing:333201 · https://boardgamegeek.com/boardgameexpansion/449808/skull-king-expansion-pack
- [S14] The Board Game Family — « The new Skull King! » (15/09/2021 : Baleine blanche, 2 joueurs, score Rascal, Cannonball/Grapeshot, bonus 40 vs 50) : https://www.theboardgamefamily.com/2021/09/the-new-skull-king
- [S15] Manuals+ — extrait du rulebook Legendary Expansion 2018/2020 (Mermaids, Butin, Kraken, pouvoirs) : https://manuals.plus/m/42f988a64ce4ad85c11c5f551c62747b8fc638f9e1c117289cd8ff5e644380d4
- [S16] Dragon's Den Games — Skull King & Expansion Pack (contenus/édition 2018) : https://dragonsdengames.com/products/skull-king · https://dragonsdengames.com/products/skull-king-expansion-pack
- [S17] Pointster — Skull King rules & scoring (recoupement Rascal, Butin, 2 joueurs, ambigüités) : https://pointster.app/games/skull-king
- [S18] BoardGameArchive — Skull King rules & scoring : https://boardgamearchive.com/games/skull-king
- [S20] Meepletron — Skull King rules/refresher & FAQ (extraits via recherche, page JS non rendue par fetch direct) : https://www.meepletron.com/games/skull-king · https://www.meepletron.com/games/skull-king/refresher
- [S23] Asmodee Canada — Skull King: Expansion Pack (19 cartes, 2025, compatibilité Baleine blanche) : https://shop.asmodee.ca/en/gpb1468
- [S24] Règles FR 2022 (Play-in PDF, version 2022) : https://media.play-in.com/pdf/rules_games/skull_king_regles_fr.pdf

### Technologies & animations
- [S21] PixiJS — Rendering (WebGL recommandé, WebGPU expérimental), Performance tips, releases v8.24 (déc. 2026) : https://pixijs.com/8.x/guides/components/renderers · https://pixijs.com/8.x/guides/concepts/performance-tips · https://github.com/pixijs/pixijs/releases
- [S22] Motion (ex-Framer Motion) — Performance (WAAPI/compositor), React, changelog : https://motion.dev/docs/performance · https://motion.dev/docs/react · https://github.com/motiondivision/motion/blob/main/CHANGELOG.md

### Fichiers du dépôt inspectés (état au 30/12/2026)
- [S25] `AGENTS.md`, `docs/RULES.md`, `docs/CONTEXT.md`, `docs/ROADMAP.md`, `docs/agents/rules/04-docs.md`,
  `docs/MAINTENANCE.md`, `.agents/skills/{mini-jeux-web,sigilos-da-wakfu,illustrations-gouache,route-securite}/SKILL.md`,
  `package.json`, `docker-compose.prod.yml`, `prisma/schema.prisma`,
  `src/server/games/{mini-games-status,game-identity,public-guest-identity}.ts`,
  `src/server/games/SigilBomb/{BombManager,SigilBombRoom,BombRules}.ts`,
  `src/server/games/SigilAtelier/{RecipeManager,RecipeRoom}.ts`,
  `src/server/websocket/server.ts`, `src/lib/ratelimit.ts`, `src/lib/i18n/**`,
  `src/app/da-wakfu.css`, `src/app/dashboard/[guildId]/mini-jeux/page.tsx`,
  `src/app/dashboard/[guildId]/mini-jeux/sigil-bomb/page.tsx`,
  `src/components/worldmap/{interactive-map-v2,GeoguesserHUD,MapHelpCard}.tsx`,
  `src/components/bomb/BombGame.tsx`, `src/components/bomb/useBombSounds.ts`,
  `src/components/atelier/AtelierKerubimGame.tsx`,
  `src/app/sigil-guesser/_components/{PublicGuesserClient,PublicGuesserRooms}.tsx`,
  `src/components/games/mini-games-immersive.tsx`, `src/components/tour/{tour-provider,module-tour-replay-button}.tsx`,
  `public/assets/dofus/**`, `public/game-data/**`, `src/data/**`, `scripts/{check-media-metadata,compress-images}.ts/mjs`.

---

## 9. Annexes — aide-mémoire de score & glossaire FR/EN

### 9.1 Aide-mémoire score classique (4 joueurs, exemple)

| Manche | Cartes | Mise | Plis | Base | Bonus | Total manche |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 1 | 1 | +20 | 0 | +20 |
| 4 | 4 | 2 | 4 | −20 (écart 2) | 0 (bonus perdus) | −20 |
| 7 | 7 | 0 | 0 | +70 | 0 | +70 |
| 9 | 9 | 0 | 1 | −90 | 0 | −90 |
| 10 | 10 | 3 | 3 | +60 | +10 (14 vert) +30 (Skull King capture Pirate) | +100 |

### 9.2 Glossaire FR/EN

| FR (officiel / SigilOS) | EN | Signification |
|---|---|---|
| Pli | Trick | Tour où chaque joueur pose une carte |
| Manche | Round | 1 à 10 cartes par joueur |
| Mise / Pari | Bid | Nombre exact de plis annoncé |
| Couleur demandée | Lead suit | Couleur fixée par la première carte numérotée |
| Atout | Trump | Drapeau pirate noir |
| Fuite / Repli | Escape | Carte qui perd |
| Butin | Loot | Fuite + alliance |
| Dernière salve | The Last Volley | 2e carte après tous, saute le dernier pli |
| Second | First Mate Con | Bat les Pirates, copie leurs pouvoirs |
| Créature marine | Sea Monster | Kraken, Baleine blanche, Raie tachetée |
| Rascal scoring | Rascal's Scoring | 10/carte, tout/moitié/rien |
| Grapeshot / Cannonball | — | Rascal standard / 15 par carte si exact |
