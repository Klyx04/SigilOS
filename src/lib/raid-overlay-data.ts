export interface SafeTravelStep {
  stepNum: number;
  label: string;
  coords?: string;
  command?: string;
  action: string;
  warning?: string;
  isBlockPoint?: boolean;
}

export interface SafeTravelRoute {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  dangerWarning?: string;
  steps: SafeTravelStep[];
}

export interface FloorSaltDeposit {
  floor: string;
  zoneName: string;
  luminomachines: { coords: string; command: string }[];
  salts: { coords: string; command: string; note?: string }[];
}

export interface RaidStep {
  id: string;
  floor: string;
  title: string;
  bossName?: string;
  bossHp?: string;
  /**
   * Fiche bestiaire liée (lot 5) : le nom du boss devient cliquable dans
   * l'étape et ouvre la modale d'encyclopédie (`RAID_BESTIARY`). Slug
   * `slugifyBossName` (ex. `krak-haine`) — hérité par la locale EN via spread.
   */
  monsterSlug?: string;
  coords: string;
  travelCommand: string;
  primaryImage: string;
  secondaryImages?: { label: string; src: string }[];
  summary: string;
  bullets: string[];
  alert?: { label: string; desc: string; danger?: boolean };
  keyMechanics: { label: string; desc: string; danger?: boolean }[];
  strategy: string[];
  proTips: string[];
  hasExecrabePad?: boolean;
  hasBurstGuide?: boolean;
  hasSafeTravelGuide?: boolean;
  /**
   * Itinéraire détaillé lié (onglet Trajets) : rend un bouton « Voir le trajet »
   * qui saute exactement sur la route (id de `safeRoutes`). Jamais de chemin en dur.
   */
  linkedRouteId?: string;
}

export interface BurstOptiData {

  rules: string[];
  scale: { dmg: string; pts: string; note?: string }[];
  classes: {
    classId: string;
    category: string;
    keySpells: string;
  }[];
  keyItems: { name: string; desc: string }[];
}

export interface RaidData {
  id: "gigalodon" | "jardin-eternel";
  name: string;
  shortName: string;
  worldId: number;
  zoneName: string;
  badge: string;
  themeColor: string;
  guideUrl: string;
  description: string;
  steps: RaidStep[];
  safeRoutes?: SafeTravelRoute[];
  saltLocations?: FloorSaltDeposit[];
  burstOpti?: BurstOptiData;
}

export const RAIDS_DATA: Record<string, RaidData> = {
  gigalodon: {
    id: "gigalodon",
    name: "Gouffre du Gigalodon",
    shortName: "Gigalodon",
    worldId: 37,
    zoneName: "Gouffre Abyssal · Monde 37",
    badge: "Raid 12 Joueurs · Niv. 200",
    themeColor: "#06b6d4",
    guideUrl: "/guides/raid-gigalodon-dofus-guide",
    description: "Descente en 6 étages abyssaux pour sécuriser les 4 fragments du coffre et terrasser le Gigalodon en 3 tours de burst.",
    steps: [
      {
        id: "step-1",
        floor: "Étage -1",
        title: "Camp de base & Minage",
        bossName: "Nettoyage 18 groupes",
        coords: "[3, 2]",
        travelCommand: "/travel 3,2",
        primaryImage: "/images/guides/gigalodon/04-coffre-du-raid.jpg",
        secondaryImages: [
          { label: "Gisements de sel marin", src: "/images/guides/gigalodon/27-gisement-sel.jpg" },
          { label: "Luminomachine du camp", src: "/images/guides/gigalodon/18-luminomachine.jpg" }
        ],
        summary: "Camp de base. Scindez le raid en escouades de 3 à 6 (ex. 3×4 à 12 joueurs) pour nettoyer les 5 cartes et miner le sel.",
        bullets: [
          "18 groupes sans repop — à répartir en escouades de 3 à 6 (ex. 3×4 à 12 joueurs)",
          "Nettoyer les 5 cartes en parallèle (chrono 60 min)",
          "Minage : 4 filons de sel ([3, 2], [2, 2], [4, 2], [3, 3])",
          "Tous les monstres : drop possible du 1er fragment de clé (1 % de base, commun au raid)",
          "Conserver les stocks de sel pour les boss suivants"
        ],
        alert: {
          label: "Paliers 5 000 / 7 000 / 10 000 pts au coffre",
          desc: "4e fragment Krak'Haine : 1 % sous 5 000 pts, 5 % entre 5 000 et 7 000, 10 % entre 7 000 et 10 000, 20 % dès 10 000.",
          danger: true
        },
        keyMechanics: [
          {
            label: "Paliers 5 000 / 7 000 / 10 000 pts au coffre",
            desc: "Taux du 4e fragment Krak'Haine selon le score déposé : 5 % dès 5 000, 10 % dès 7 000, 20 % dès 10 000 (1 % en dessous de 5 000).",
            danger: true
          },
          {
            label: "3 escouades de 4",
            desc: "18 groupes sans repop. Nettoyer les 5 cartes en parallèle pour préserver le chrono global (60 min)."
          },
          {
            label: "1er fragment de clé",
            desc: "Drop commun possible sur n'importe quel monstre de l'étage (1 % de base)."
          }
        ],
        strategy: [
          "Répartir le raid en escouades de 3 à 6 joueurs (ex. 3×4 à 12) dès l'entrée.",
          "Miner les 4 filons de sel marin en [3, 2], [2, 2], [4, 2] et [3, 3].",
          "Conserver le sel : la luminomachine démarre déjà au Niveau 4.",
          "Prendre la sortie vers l'étage -2 en [4, 3]."
        ],
        proTips: [
          "Marchande PNJ : vend des potions de soin (aucun échange entre joueurs possible).",
          "Ne tentez pas le succès '100 Sels' lors d'un run de score (100 sels affichés = autant de sel non dépensé en lumière)."
        ]
      },
      {
        id: "step-2",
        floor: "Étage -2",
        title: "Boss 1 : Mureine des Abysses",
        bossName: "Mureine",
        monsterSlug: "mureine",
        bossHp: "51 000 PV",
        coords: "[4, 7]",
        travelCommand: "/travel 4,7",
        primaryImage: "/images/guides/gigalodon/46-boss-mureine.jpg",
        secondaryImages: [
          { label: "Technique de blocage en coin", src: "/images/guides/gigalodon/58-placement-blocage-mureine.jpg" },
          { label: "Accès à l'antre (trou central)", src: "/images/guides/gigalodon/44-position-mureine.jpg" }
        ],
        summary: "Anguille colossale (51 000 PV). Accompagnée de 3 monstres normaux : Madrépire, Kokayou et Léviatank.",
        bullets: [
          "Idées noires : viser la Lumière Niveau 4 avant d'engager (Niv. 1 = +100 % PV / +500 Pui, Niv. 0 = +200 % PV / +1 000 Pui / +2 PM)",
          "Tuer en priorité les 3 monstres normaux (Madrépire, Kokayou, Léviatank)",
          "Disperssssion 700 eau à 10 PO sans LdV 2×/tour → invoque une Murare au contact (+100 Pui par Murare au début de son tour)",
          "Corroside (Murare) 400 feu + état cumulable : +250 feu vol de vie par ligne subie (max 10×/tour) · Tuer une Murare retire Corroside dans un cercle de 2 cases (Antidote)",
          "Cuirage 800 air + 2 000 bouclier (2 tours) aux Murares alignées · Triplicité 1 150 terre à 1 PO",
          "Panda/tank blocage : coincer la Mureine en coin derrière ses propres Murares (6 PM, 264 esquive PM, 230 fuite)",
          "Victoire = 2e fragment de clé + Unité de Mureine (1 000 pts coffre) + ≥ 1 Sel des profondeurs par joueur"
        ],
        alert: {
          label: "Lumière Niveau 4 fortement conseillée",
          desc: "Rechargez la Luminomachine en [4, 5] ou [2, 7] au Niv. 4 avant de lancer le combat ! À l'intensité 1 (nouvel étage), la Mureine a déjà +100 % PV et +500 Puissance.",
          danger: true
        },
        keyMechanics: [
          {
            label: "Lumière Niveau 4 fortement conseillée",
            desc: "Recharger au Niv. 4 en [4, 5] ou [2, 7] avant d'engager : Idées noires donnent +100 % PV / +500 Pui au Niv. 1 et +200 % PV / +1 000 Pui / +2 PM au Niv. 0.",
            danger: true
          },
          {
            label: "Tuer les 3 accompagnateurs d'abord",
            desc: "Éliminer Madrépire, Kokayou et Léviatank au T1-T2 pour libérer la vue."
          },
          {
            label: "Invocations Murares",
            desc: "Invoque jusqu'à 2 Murares/tour (max 10) au contact de la cible de Disperssssion ; +100 Pui par Murare en vie. Tuer une Murare retire Corroside (cercle 2) ; Corroside ajoute +250 feu vol de vie par ligne subie (10×/tour max)."
          }
        ],
        strategy: [
          "Panda blocage : isoler la Mureine dans un angle derrière 2 Murares ou invocations.",
          "Tenir la Mureine à distance (> 10 PO), ou lui retirer ses PM / la tacler (264 esquive PM, 230 fuite).",
          "Éliminer les 3 monstres normaux, puis burst la Mureine.",
          "Descendre vers l'étage -3 via l'accès en [2, 7]."
        ],
        proTips: [
          "Équiper du stuff rési Eau et Terre sur le tank au contact.",
          "Le retrait PM neutralise une grande partie de sa mobilité."
        ]
      },
      {
        id: "step-3",
        floor: "Étage -3",
        title: "Falaise Noyée & Luminarium",
        bossName: "Énigme des Poissons-Lanternes",
        coords: "[4, 12]",
        travelCommand: "/travel 4,12",
        primaryImage: "/images/guides/gigalodon/62-mur-luminarium.jpg",
        secondaryImages: [
          { label: "Méthode d'allumage par cascade", src: "/images/guides/gigalodon/65-methode-solution-luminarium.jpg" }
        ],
        summary: "Grotte du Luminarium. Énigme sur un mur vertical (grille 4×4 de poissons-lanternes). Zéro combat, zone safe.",
        bullets: [
          "Zone 100% safe : aucun monstre, aucun sel à dépenser",
          "Désigner 1 seul joueur pour manipuler la grille murale (30 s suffisent)",
          "Principe Lights Out : chaque clic inverse le poisson et ses 4 voisins",
          "Méthode cascade : cliquer sur la ligne du dessous pour allumer les lampes éteintes du dessus",
          "Dès que le mur s'ouvre, traverser vers l'étage -4"
        ],
        alert: {
          label: "1 seul joueur clique sur le mur",
          desc: "Tous les autres joueurs restent en retrait : plusieurs personnes qui cliquent en même temps risquent d'annuler vos clics !",
          danger: false
        },
        keyMechanics: [
          {
            label: "1 seul joueur manipule le mur",
            desc: "Désigner un seul joueur pour la grille murale : inutile de gaspiller des sels ici, la zone est safe.",
            danger: true
          },
          {
            label: "Zéro sel dépensé",
            desc: "Zone sans combat : préservez l'intégralité de vos réserves de sel."
          }
        ],
        strategy: [
          "Tous les joueurs en retrait, un seul joueur manipule la grille murale.",
          "Cascade : Ligne 1 éteinte ➔ cliquer Ligne 2.",
          "Ligne 2 éteinte ➔ cliquer Ligne 3 · Ligne 3 ➔ cliquer Ligne 4.",
          "Ajuster les coins de la Ligne 4 pour illuminer l'ensemble.",
          "Traverser vers l'étage -4 dès l'effondrement du mur."
        ],
        proTips: [
          "Consultez l'image de solution intégrée si le schéma est bloqué.",
          "Ne rechargez aucune machine ici : stockez pour Exécrabe et Willorque."
        ]
      },
      {
        id: "step-4",
        floor: "Étage -4",
        title: "Boss 2 : Terrier d'Exécrabe",
        bossName: "Exécrabe",
        monsterSlug: "execrabe",
        bossHp: "100 000 PV",
        coords: "[9, 11]",
        travelCommand: "/travel 9,11",
        primaryImage: "/images/guides/gigalodon/71-boss-execrabe.jpg",
        secondaryImages: [
          { label: "Statues de l'énigme sous le lac", src: "/images/guides/gigalodon/89-statues-enigme-execrabe.jpg" },
          { label: "Ouverture du raccourci en [6, 10]", src: "/images/guides/gigalodon/95-ouverture-raccourci.jpg" }
        ],
        summary: "Crustacé massif aux 4 apparences. Mémorisation obligatoire des 4 formes pour activer les statues sous le lac.",
        bullets: [
          "100 000 PV, Indéplaçable · Seuils 80/60/40/20k, ordre des 4 formes ALÉATOIRE à chaque raid",
          "Effets par seuil : Coquillage +5 000 bouclier · Oursin renvoi 20 % · Perle -63 PO 2 tours · Poulpe attire 10 cases",
          "Bisque 950 (élément/zone selon la forme) · Canopince 600 eau/air mêlée · Encornage 850 terre + repousse 7",
          "Noter l'ordre des 4 formes élémentaires aux seuils de PV (Coquillage, Oursin, Perle, Poulpe)",
          "Statues sous le lac en [9, 11] : -1 000 pts par erreur et retour au début (le score peut devenir négatif !)",
          "Lumière Niveau 4 fortement conseillée (Luminomachines [5, 11] et [8, 11]) — 5 monstres accompagnateurs",
          "Pince d'Exécrabe : drop garanti pour ouvrir le raccourci majeur en [6, 10]",
          "Remonter au coffre déposer les reliques avant -5 (fortement conseillé : le score fait passer le drop du 4e fragment à 5 / 10 / 20 %)",
        ],
        alert: {
          label: "Noter l'ordre des formes & -1 000 pts/erreur",
          desc: "Notez les 4 formes via le pad ci-dessous. Toute erreur sous le lac en [9, 11] inflige -1 000 points au raid !",
          danger: true
        },
        keyMechanics: [
          {
            label: "Noter l'ordre des 4 formes (aléatoire)",
            desc: "Seuils 80/60/40/20k : Coquillage (Terre), Oursin (Air), Perle (Feu), Poulpe (Eau) — l'ordre change à chaque raid. Noter l'ordre réel avec le pad.",
            danger: true
          },
          {
            label: "Pénalité -1 000 pts par erreur",
            desc: "Cliquer sur une mauvaise statue sous le lac retire 1 000 points au raid et réinitialise la séquence !",
            danger: true
          },
          {
            label: "Pince d'Exécrabe",
            desc: "Drop garanti (100 % sur un joueur). Permet d'ouvrir le raccourci en [6, 10] vers [4, 7] (-2)."
          }
        ],
        strategy: [
          "Éliminer les 5 monstres d'accompagnement en retirant les PM d'Exécrabe.",
          "Noter l'ordre des formes au fur et à mesure avec notre pad.",
          "Après victoire : cliquer sur l'eau en [9, 11] et activer les 4 statues dans l'ordre.",
          "Le joueur détenant la Pince clique sur le poisson-lanterne en [6, 10] pour ouvrir le raccourci.",
          "Remonter au coffre déposer les trésors (recommandé avant -5 : augmente le taux du 4e fragment)."
        ],
        proTips: [
          "L'Exécrabe n'a que 64 Esquive PM : le retrait PM le neutralise complètement.",
          "Les statues au bord de la map de combat s'illuminent en bleu à chaque palier."
        ],
        hasExecrabePad: true
      },
      {
        id: "step-5",
        floor: "Étage -1",
        title: "Dépôt Stratégique au Coffre",
        bossName: "Validation Palier 10k",
        coords: "[3, 2]",
        travelCommand: "/travel 3,2",
        primaryImage: "/images/guides/gigalodon/04-coffre-du-raid.jpg",
        summary: "Remontée conseillée au coffre avant l'étage -5. Le taux du 4e fragment Krak'Haine passe de 1 % (< 5 000 pts) à 5 % (5 000–7 000), 10 % (7 000–10 000) puis 20 % (≥ 10 000).",
        bullets: [
          "Échanges impossibles en raid : chaque joueur dépose son propre butin au coffre (d'autres peuvent commencer le farm en -5)",
          "Ressources à poser : Mureine (1 000) + Exécrabe (5 000) + minerais (Quartz 2 → Onyx 30) = ≥ 10 000 pts — le Sel des profondeurs ne rapporte aucun point",
          "Paliers de drop du 4e fragment sur Krak'Haine (-5) : 5 % dès 5 000 pts, 10 % dès 7 000, 20 % dès 10 000",
          "Itinéraire safe : [6, 10] ➔ [4, 7] ➔ /travel 2,7 ➔ /travel 3,2",
          "Redescendre vers l'étage -5 une fois le palier 10 000 validé"
        ],
        alert: {
          label: "Dépôt au coffre avant l'étage -5",
          desc: "Aucun échange possible entre joueurs ! Chaque personnage dépose ses propres ressources pour sécuriser le score et augmenter le drop du 4e fragment (1 % → 5 / 10 / 20 %).",
          danger: true
        },
        keyMechanics: [
          {
            label: "Échanges strictement impossibles",
            desc: "Aucun échange entre joueurs. Chaque membre dépose lui-même ses récoltes ; il est conseillé de remonter au moins les ressources des boss et le porteur de la Pince.",
            danger: true
          },
          {
            label: "Paliers de score = taux de drop",
            desc: "4e fragment Krak'Haine : 5 % (5 000–7 000), 10 % (7 000–10 000), 20 % (≥ 10 000) — 1 % en dessous de 5 000.",
            danger: true
          }
        ],
        strategy: [
          "Emprunter le raccourci en [6, 10] ➔ [4, 7] ➔ /travel 2,7 ➔ /travel 3,2.",
          "Les joueurs concernés cliquent sur le coffre et déposent leurs ressources (boss + minerais).",
          "Vérifier dans l'interface le palier atteint (5 000 / 7 000 / 10 000 points).",
          "Redescendre vers l'étage -5 via le raccourci."
        ],
        proTips: [
          "Sans ce palier, vous risquez d'épuiser le chrono de 60 min sur les Krak'Haine.",
          "Pensez à racheter des potions à la marchande PNJ si nécessaire."
        ],
        hasSafeTravelGuide: true
      },
      {
        id: "step-6",
        floor: "Étage -5",
        title: "Ossuaire Abyssal : Krak'Haine",
        bossName: "Collecte Fragment 4",
        monsterSlug: "krak-haine",
        coords: "[10, 14]",
        travelCommand: "/travel 10,14",
        primaryImage: "/images/guides/gigalodon/95-ouverture-raccourci.jpg",
        summary: "Zone d'ossements géants. Le 4e fragment se drop uniquement sur les Krak'Haine ; le taux dépend du score déposé (1 % à 5 / 10 / 20 %).",
        bullets: [
          "Farmer les packs avec Krak'Haine en escouades (repop rapide, 1 à 20 combats selon le taux)",
          "Drop commun à tout le raid : dès qu'une team obtient le fragment, tous les membres l'ont (altération)",
          "Un seul groupe de l'étage n'a pas de Krak'Haine : la carte [12, 14] (privilégier les packs à 2 Krak'Haine)",
          "Piège map [12, 13] : le clic sur l'os marin casse l'autopilote et l'autofollow — reprendre en manuel",
          "Dès l'obtention des 4 fragments : regrouper tout le monde en [10, 14]",
          "Prendre la cage de plongée en [10, 14] vers l'étage -6"
        ],
        alert: {
          label: "Piège map [12, 13] : coupure autopilote",
          desc: "Sur [12, 13], cliquer sur l'os marin désactive l'autopilote et l'autofollow ! Reprendre en manuel.",
          danger: true
        },
        keyMechanics: [
          {
            label: "Map [12, 13] : os marin",
            desc: "La transition coupe l'autopilote et l'autofollow. Reprendre les commandes manuelles.",
            danger: true
          },
          {
            label: "Drop partagé",
            desc: "Dès validation du combat, le fragment s'ajoute pour les 12 joueurs."
          }
        ],
        strategy: [
          "Engager les packs avec Krak'Haine en groupes de 4.",
          "Vérifier l'altération de personnage 'Quatrième fragment de clef'.",
          "Regrouper le raid en [10, 14] dès validation.",
          "Prendre la cage de plongée vers l'étage -6."
        ],
        proTips: [
          "Gisements de sel : [11, 14], [12, 14], [12, 13], [11, 13].",
          "Les Krak'Haine repopent très vite : enchaînez sans attendre."
        ]
      },
      {
        id: "step-7",
        floor: "Étage -6",
        title: "Boss 3 : Sombrefond de Willorque",
        bossName: "Willorque",
        monsterSlug: "willorque",
        bossHp: "62 000 PV",
        coords: "[11, 16]",
        travelCommand: "/travel 11,16",
        linkedRouteId: "remontee-willorque",
        primaryImage: "/images/guides/gigalodon/103-boss-willorque.jpg",
        secondaryImages: [
          { label: "Panda Cheese : isolement en coin", src: "/images/guides/gigalodon/116-blocage-willorque-pandawa.jpg" },
          { label: "Map Willorque dans l'obscurité", src: "/images/guides/gigalodon/108-map-willorque-sombre.jpg" }
        ],
        summary: "Boss enraciné (62 000 PV), SEUL sur la carte [11, 16]. Obscurité totale permanente (aggro 10 PO / 5 s). Zéro monstre, 10 poissons-lanternes intuables.",
        bullets: [
          "Aggro immédiate à 10 PO en 5 secondes dans le noir (entrer groupés et prêts)",
          "Boss seul : 0 monstre, 10 poissons-lanternes (550 000 PV, 200 % résis, non tuables) — 4 allumés au départ",
          "Seuil 43 400 PV = Random Fish : toutes les lanternes s'éteignent, Light Count 0 % → Sombre Chant ~1 400 + C'est assez (10 PM, invisible)",
          "Light Count +10 % par lanterne allumée · 100 % = −20 % résistance 1 tour · Lanterne allumée à ≤ 3 PO soigne 20 % PV max · Éteinte à ≤ 3 PO = 20 % PV actuels en dégâts neutres",
          "Pandawa fortement conseillé : porter Willorque dans un coin sans lanterne à ≤ 3 PO et le bloquer avec 2 persos au CaC (sinon 4 persos autour)",
          "En coin loin des lanternes : plus de soin de 20 %, C'est assez sans effet (immobile) ; Sombre Chant ~1 400 reste tankable",
          "Focus 100% DPS sur le boss (ignorer les lanternes) ➔ Relique +10 000 pts"
        ],
        alert: {
          label: "Panda Cheese : isoler Willorque en coin",
          desc: "Porter Willorque dans un coin sans lanterne à 3 PO ou moins et le bloquer au CaC : plus de soin de 20 %, C'est assez neutralisé ; à 43 400 PV, Sombre Chant monte à ~1 400 (tankable).",
          danger: true
        },
        keyMechanics: [
          {
            label: "Aggro immédiate (10 PO / 5 sec)",
            desc: "Entrer tous groupés et prêts ! Willorque agresse à 10 cases en 5s dans le noir.",
            danger: true
          },
          {
            label: "Panda Cheese : isoler loin des lanternes",
            desc: "Coin sans poisson-lanterne à ≤ 3 PO : annule les soins de 20 % et neutralise C'est assez (Willorque bloqué au CaC).",
            danger: true
          },
          {
            label: "Zéro lanterne (focus boss)",
            desc: "Ignorer les 10 lanternes : focus 100% DPS sur Willorque (+10 000 pts de relique au coffre)."
          }
        ],
        strategy: [
          "Entrer prêts sur la carte [11, 16] pour contrer l'agression immédiate.",
          "Pandawa : porter Willorque dans un coin éloigné des lanternes et le bloquer au CaC (2 persos, ou 4 autour sans Pandawa).",
          "Contact au CaC avec résistances feu ; reste du raid à distance (Sombre Chant porte à 10 PO).",
          "Après victoire : remonter au coffre (-1) via le trajet détaillé ci-dessous, poser la relique (+10 000 pts) et engager le Gigalodon !"
        ],
        proTips: [
          "Option du jeu : 'Afficher les entités au premier plan' pour cibler Willorque facilement.",
          "Insensible aux Idées Noires : aucun sel requis dans ce combat.",
          "Sans Pandawa : entourez Willorque avec 4 personnages et appliquez un malus de soins reçus."
        ]
      },
      {
        id: "step-8",
        floor: "Hub -1",
        title: "Combat Ultime : Le Gigalodon",
        bossName: "Gigalodon (Burst 3 Tours)",
        monsterSlug: "gigalodon",
        coords: "[3, 2]",
        travelCommand: "/travel 3,2",
        primaryImage: "/images/guides/gigalodon/118-boss-gigalodon.jpg",
        secondaryImages: [
          { label: "Hitbox & Dents de l'Amer", src: "/images/guides/gigalodon/125-glyphe-hitbox-gigalodon.jpg" },
          { label: "Zone d'attrapage (devant la gueule)", src: "/images/guides/gigalodon/127-zone-attrapage-gigalodon.jpg" },
          { label: "Exemple de zones Gigarâle (3 PO)", src: "/images/guides/gigalodon/131-sort-gigarale-exemple-zones.jpg" },
          { label: "Sort Ultrasplash (cônes latéraux)", src: "/images/guides/gigalodon/130-sort-ultrasplash.jpg" },
          { label: "Sort Tournageoire (repousse 7 cases)", src: "/images/guides/gigalodon/129-sort-tournageoire.jpg" }
        ],
        summary: "Phase de burst chronométrée en 3 tours depuis le coffre (-1). Victoire automatique au T4 via Gigalodoom. But : burst max pour saturer le score (+15 000 pts) !",
        bullets: [
          "3 tours de jeu seulement (+ 3 min de prépa) : fin automatique et victoire au T4 via Gigalodoom",
          "Le boss joue 2×/tour (début + milieu) · Maxquale 500 air PO infinie sans LdV 5×/tour",
          "Jamais sur les 3 cases devant la gueule : avalé au tour suivant ; si personne ne marche sur le glyphe noir, recraché (80 % PV actuels terre), sinon OS du perso avalé",
          "Placement en diagonales : esquive les cônes d'Ultrasplash (700 eau) ; rester loin des bords pour éviter Tournageoire (700 terre + repousse 7 cases)",
          "3 cases d'écart minimum entre chaque allié : Gigarâle ricoche à 2 PO (700 dmg terre)",
          "Privilégier le monocible pur : les sorts de zone ne tapent qu'une seule fois sur la hitbox"
        ],
        alert: {
          label: "3 règles vitales de survie",
          desc: "Diagonales · 3 cases d'écart entre alliés · Jamais devant la gueule (glyphe noir = OS du perso avalé si un allié marche dessus).",
          danger: true
        },
        keyMechanics: [
          {
            label: "Jamais devant la gueule",
            desc: "Terminer sur les 3 cases mêlée = avalé. Si un allié marche sur le glyphe noir, le perso avalé est OS ; sinon il est recraché avec 80 % de ses PV actuels en terre.",
            danger: true
          },
          {
            label: "3 cases d'écart entre alliés",
            desc: "Gigarâle inflige 700 dmg terre et ricoche à 2 PO. 3 cases d'écart = 0 dégât.",
            danger: true
          },
          {
            label: "Placement en diagonales",
            desc: "Esquive les cônes d'eau et évite la projection de 7 cases contre les berges."
          }
        ],
        strategy: [
          "T1 : Placement en diagonales, Nébuleux actif (+20 % tours impairs), pose des vulnérabilités/boosts (Pandawa Brassage/Vulnérabilité, Iop Massacre/Puissance, Sram Marque Mortuaire, Thanathena).",
          "T2 : Préparation des débuffs et des boosts, maintien des 3 cases d'écart.",
          "T3 : Burst maximal monocible avec Nébuleux (+20 % tours impairs, Colère/gros sorts) avant Gigalodoom au T4."
        ],
        proTips: [
          "Le boss joue 2 fois par tour : en début de tour et au milieu du groupe.",
          "Les sorts de zone ne touchent qu'une seule fois : privilégier le monocible pur."
        ],
        hasBurstGuide: true
      }
    ],
    safeRoutes: [
      {
        id: "remontee-execrabe",
        title: "Remontée post-Exécrabe",
        subtitle: "Boucle vers le coffre (-1) pour valider le palier > 10 000 pts",
        badge: "Pivot Majeur · Drop 20%",
        dangerWarning: "Aucun échange possible : les 12 joueurs doivent remonter au coffre déposer leurs ressources !",
        steps: [
          {
            stepNum: 1,
            label: "Sortie Étage -4",
            coords: "[6, 10]",
            command: "/travel 6,10",
            action: "Depuis la salle du boss ou des statues en [9, 11], travel vers [6, 10]."
          },
          {
            stepNum: 2,
            label: "Passage Secret (Poisson-Lanterne)",
            coords: "[6, 10]",
            command: "/travel 6,10",
            action: "Le joueur avec la Pince clique sur le poisson-lanterne en [6, 10]. Tout le monde traverse vers [4, 7] (-2).",
            isBlockPoint: true,
            warning: "Coupure autopilote : seul le joueur porteur de la Pince d'Exécrabe peut ouvrir !"
          },
          {
            stepNum: 3,
            label: "Traversée Étage -2 vers -1",
            coords: "[2, 7]",
            command: "/travel 2,7",
            action: "Depuis [4, 7], travel vers [2, 7] puis cliquer sur l'accès pour remonter à l'étage -1."
          },
          {
            stepNum: 4,
            label: "Arrivée au Coffre du Raid",
            coords: "[3, 2]",
            command: "/travel 3,2",
            action: "Depuis [4, 3], travel vers [3, 2]. Les 12 joueurs vident leur sacoche au coffre (>10 000 pts validés)."
          }
        ]
      },
      {
        id: "redescente-krakhaine",
        title: "Redescente vers Krak'Haine (-5)",
        subtitle: "Accès à l'Ossuaire Abyssal pour dropper le 4e Fragment (20%)",
        badge: "Accès Ossuaire",
        dangerWarning: "Attention sur [12, 13] : le clic sur l'os marin casse net l'autopilote et l'autofollow !",
        steps: [
          {
            stepNum: 1,
            label: "Descente vers Étage -2",
            coords: "[4, 3]",
            command: "/travel 4,3",
            action: "Depuis le coffre [3, 2], travel en [4, 3] et descendre par l'échelle vers l'étage -2."
          },
          {
            stepNum: 2,
            label: "Grotte du Raccourci vers -4",
            coords: "[4, 7]",
            command: "/travel 4,7",
            action: "En [4, 7], emprunter la grotte en bas à droite pour réapparaître directement en [6, 10] (-4)."
          },
          {
            stepNum: 3,
            label: "Accès sous le Lac vers -5",
            coords: "[9, 11]",
            command: "/travel 9,11",
            action: "Travel vers [9, 11], cliquer sur l'eau (statues résolues) puis sortie bas droite vers -5."
          },
          {
            stepNum: 4,
            label: "Transition Os Marin",
            coords: "[12, 13]",
            command: "/travel 12,13",
            action: "Sur [12, 13], cliquer sur l'os marin pour descendre. L'autopilotage se coupe ici !",
            isBlockPoint: true,
            warning: "Reprenez le contrôle manuel sur cette carte pour éviter les aggros !"
          },
          {
            stepNum: 5,
            label: "Cage de Plongée vers -6",
            coords: "[10, 14]",
            command: "/travel 10,14",
            action: "Farmer les Krak'Haine jusqu'au 4e fragment (20%). Puis tout le raid prend la cage en [10, 14]."
          }
        ]
      },
      {
        id: "remontee-willorque",
        title: "Remontée Post-Willorque",
        subtitle: "Dépôt des 10 000 pts de Willorque & Engagement du Combat Final",
        badge: "Phase Finale",
        dangerWarning: "Noirceur de Willorque sur le dos : en cas de défaite vous êtes téléporté en haut et vous perdez les ressources ! Suivez les positions une par une.",
        steps: [
          {
            stepNum: 1,
            label: "Victoire Willorque",
            coords: "[11, 16]",
            command: "/travel 11,16",
            action: "Willorque vaincu ➔ Obtention de la 'Noirceur de Willorque' (+10 000 pts au coffre)."
          },
          {
            stepNum: 2,
            label: "Retour Cage de Plongée",
            coords: "[10, 14]",
            command: "/travel 10,14",
            action: "Reprendre la cage de plongée vers l'étage -5."
          },
          {
            stepNum: 3,
            label: "Traversée -5 vers le Raccourci",
            coords: "[6, 10]",
            command: "/travel 6,10",
            action: "Depuis [10, 14], passer par [12, 13] (attention : l'os marin coupe l'autopilote, reprendre en manuel !) puis [9, 11] jusqu'en [6, 10]. Rester en lumière pour éviter les aggros à 10 PO.",
            isBlockPoint: true,
            warning: "Reprendre le contrôle manuel dès [12, 13] : l'autopilote est coupé, les monstres agressent jusqu'à 10 cases !"
          },
          {
            stepNum: 4,
            label: "Raccourci Poisson-Lanterne",
            coords: "[4, 7]",
            command: "/travel 4,7",
            action: "Le porteur de la Pince clique sur le poisson-lanterne en [6, 10]. Tout le monde traverse vers [4, 7] (-2). Le raccourci coupe l'autopilote : continuer en manuel.",
            isBlockPoint: true,
            warning: "Coupure autopilote à la traversée : seul le porteur de la Pince d'Exécrabe peut ouvrir !"
          },
          {
            stepNum: 5,
            label: "Traversée Étage -2 vers -1",
            coords: "[2, 7]",
            command: "/travel 2,7",
            action: "Depuis [4, 7], travel vers [2, 7] puis cliquer sur l'accès pour remonter à l'étage -1."
          },
          {
            stepNum: 6,
            label: "Arrivée au Coffre du Raid",
            coords: "[3, 2]",
            command: "/travel 3,2",
            action: "Depuis [4, 3], travel vers [3, 2]. Les 12 joueurs vident leur sacoche au coffre (relique de Willorque incluse)."
          },
          {
            stepNum: 7,
            label: "Lancement Gigalodon",
            coords: "[3, 2]",
            command: "/travel 3,2",
            action: "Parler au coffre en [3, 2] pour déclencher le combat de 3 tours contre le Gigalodon !"
          }
        ]
      }
    ],
    saltLocations: [
      {
        floor: "Étage -1",
        zoneName: "Avant-poste des Explorateurs",
        luminomachines: [
          { coords: "[3, 2]", command: "/travel 3,2" },
          { coords: "[4, 3]", command: "/travel 4,3" }
        ],
        salts: [
          { coords: "[3, 2]", command: "/travel 3,2" },
          { coords: "[2, 2]", command: "/travel 2,2" },
          { coords: "[4, 2]", command: "/travel 4,2" },
          { coords: "[3, 3]", command: "/travel 3,3" }
        ]
      },
      {
        floor: "Étage -2",
        zoneName: "Plateau de la Mureine",
        luminomachines: [
          { coords: "[4, 5]", command: "/travel 4,5" },
          { coords: "[2, 7]", command: "/travel 2,7" }
        ],
        salts: [
          { coords: "[3, 5]", command: "/travel 3,5" },
          { coords: "[2, 6]", command: "/travel 2,6" },
          { coords: "[4, 6]", command: "/travel 4,6" },
          { coords: "[3, 7]", command: "/travel 3,7" },
          { coords: "[4, 7]", command: "/travel 4,7", note: "2 filons" },
          { coords: "[5, 9]", command: "/travel 5,9", note: "Passage secret" }
        ]
      },
      {
        floor: "Étage -3",
        zoneName: "Falaise Noyée",
        luminomachines: [
          { coords: "[2, 9]", command: "/travel 2,9" },
          { coords: "[3, 12]", command: "/travel 3,12" }
        ],
        salts: [
          { coords: "[2, 10]", command: "/travel 2,10" },
          { coords: "[3, 10]", command: "/travel 3,10" },
          { coords: "[1, 11]", command: "/travel 1,11" },
          { coords: "[2, 12]", command: "/travel 2,12" }
        ]
      },
      {
        floor: "Étage -4",
        zoneName: "Terrier d'Exécrabe",
        luminomachines: [
          { coords: "[5, 11]", command: "/travel 5,11" },
          { coords: "[8, 11]", command: "/travel 8,11" }
        ],
        salts: [
          { coords: "[6, 11]", command: "/travel 6,11" },
          { coords: "[7, 10]", command: "/travel 7,10" },
          { coords: "[8, 10]", command: "/travel 8,10", note: "2 filons" }
        ]
      },
      {
        floor: "Étage -5",
        zoneName: "Ossuaire Abyssal",
        luminomachines: [
          { coords: "[10, 13]", command: "/travel 10,13" },
          { coords: "[10, 14]", command: "/travel 10,14" }
        ],
        salts: [
          { coords: "[11, 14]", command: "/travel 11,14" },
          { coords: "[12, 14]", command: "/travel 12,14" },
          { coords: "[12, 13]", command: "/travel 12,13" },
          { coords: "[11, 13]", command: "/travel 11,13" }
        ]
      }
    ],
    burstOpti: {
      rules: [
        "Diagonales strictes : esquive les cônes d'Ultrasplash (700 eau) et reste loin des bords (Tournageoire)",
        "3 cases d'écart entre alliés : Gigarâle ricoche à 2 PO (700 dégâts terre)",
        "0 joueur devant la gueule : les 3 cases mêlée exposent à l'avalement + glyphe noir (OS du perso avalé si un allié marche dessus)",
        "Monocible pur : les sorts de zone ne tapent qu'une seule fois sur la hitbox"
      ],
      scale: [
        { dmg: "10 000 dmg", pts: "+1 000 pts", note: "Plancher" },
        { dmg: "20 000 dmg", pts: "+2 000 pts", note: "Filet" },
        { dmg: "40 000 dmg", pts: "+3 000 pts", note: "Filet" },
        { dmg: "70 000 dmg", pts: "+4 000 pts", note: "Filet" },
        { dmg: "100 000 dmg", pts: "+5 000 pts", note: "Découverte" },
        { dmg: "130 000 dmg", pts: "+6 000 pts", note: "Progression" },
        { dmg: "160 000 dmg", pts: "+7 000 pts", note: "Progression" },
        { dmg: "200 000 dmg", pts: "+8 000 pts", note: "Progression" },
        { dmg: "250 000 dmg", pts: "+9 000 pts", note: "Bonne coordination" },
        { dmg: "300 000 dmg", pts: "+10 000 pts", note: "Palier" },
        { dmg: "400 000 dmg", pts: "+11 000 pts", note: "Palier" },
        { dmg: "500 000 dmg", pts: "+12 000 pts", note: "Compo optimisée" },
        { dmg: "600 000 dmg", pts: "+13 000 pts", note: "Palier" },
        { dmg: "800 000 dmg", pts: "+14 000 pts", note: "Palier" },
        { dmg: "1 000 000 dmg", pts: "+15 000 pts", note: "Cap Max atteint" }
      ],
      classes: [
        {
          classId: "pandawa",
          category: "Citées par DofusNoobs",
          keySpells: "Brassage, Vulnérabilité (Gigalodon indéplaçable)"
        },
        {
          classId: "iop",
          category: "Citées par DofusNoobs",
          keySpells: "Massacre, Colère T3 synchronisée, Puissance"
        },
        {
          classId: "eliotrope",
          category: "Citées par DofusNoobs",
          keySpells: "Réseau 4 portails (portée/LdV ; bonus de dégâts réservé à l'Éliotrope depuis la 3.8)"
        },
        {
          classId: "huppermage",
          category: "Citées par DofusNoobs",
          keySpells: "Volcan Terre/Feu, Cycle Élémentaire (baisse rési)"
        },
        {
          classId: "forgelance",
          category: "Alternatives viables (hors guides de référence)",
          keySpells: "Fente, Lance du Lac, Éclipse, Moulin Rouge (clean et farm AoE rapide des monstres aux étages -1 à -5)"
        },
        {
          classId: "ecaflip",
          category: "Alternatives viables (hors guides de référence)",
          keySpells: "Destin d'Écaflip, Griffe Joueuse, Mésaventure, burst critique T3"
        },
        {
          classId: "sacrieur",
          category: "Alternatives viables (hors guides de référence)",
          keySpells: "Supplice, Punition sous Souffrance 10, Déchaînement, gros finisher monocible"
        },
        {
          classId: "cra",
          category: "Alternatives viables (hors guides de référence)",
          keySpells: "Balise, Flèches Destructrice & Emplie"
        },
        {
          classId: "enutrof",
          category: "Alternatives viables (hors guides de référence)",
          keySpells: "Décadence (+puissance/PA), Maladresse (-PM), Retraite Anticipée (Corruption à réserver en ultime recours)"
        },
        {
          classId: "sram",
          category: "Citées par DofusNoobs",
          keySpells: "Marque Mortuaire (+20% subis), Coupe-Gorge"
        },
        {
          classId: "zobal",
          category: "Citées par DofusNoobs",
          keySpells: "Transfiguration, Masque Psychopathe, Furia"
        },
        {
          classId: "ouginak",
          category: "Citées par DofusNoobs",
          keySpells: "Gibier, Acharnement (+dégâts finaux)"
        }
      ],
      keyItems: [
        {
          name: "Dofus Nébuleux",
          desc: "Bonus aux tours impairs : actif T1 et T3 (+20 % dégâts)"
        },
        {
          name: "Jugement de Thanathena",
          desc: "Arme légendaire : +4% dégâts subis cumulables par frappe"
        },
        {
          name: "Trophées Arcaniste / Impétueux",
          desc: "Concentration des stats mono-élément pour les DPS principaux"
        }
      ]
    }
  },
  "jardin-eternel": {
    id: "jardin-eternel",
    name: "Sanctuaire des Jardins Éternels",
    shortName: "Sanctuaire",
    worldId: 40,
    zoneName: "Sanctuaire des Jardins Éternels",
    badge: "Raid 16 Joueurs · 20 PV",
    themeColor: "#10b981",
    guideUrl: "/guides/raid-sanctuaire-jardins-eternels-dofus-guide",
    description: "Raid collaboratif à 20 PV partagés : 4 énigmes interconnectées, 4 gardiens, corridor 60 combats solo et double boss Reine Écarlate & Princesse Maudite.",
    steps: [
      {
        id: "sanctuaire-step-1",
        floor: "Aile 1",
        title: "Réserve de Belladone & Bataille Navale",
        bossName: "Énigme des 6 Bateaux",
        coords: "[19, 15]",
        travelCommand: "/travel 19,15",
        primaryImage: "/images/guides/sanctuaire/018-26bataille.jpg",
        summary: "Bataille navale sur 2 cartes [19, 15] et [21, 17]. 1 joueur dans l'Ouvrage révèle les 6 bateaux, les tireurs coordonnent les boulets.",
        bullets: [
          "1 joueur dans l'Ouvrage clique sur les 6 bateaux en papier",
          "2 joueurs sur les grilles maritimes en [19, 15] et [21, 17]",
          "La carte [21, 17] commence la séquence de tir",
          "Combiner lettre (A à D) et chiffre (1 à 3) pour faire feu",
          "Couler les 3 bateaux sur chaque carte (6 au total)",
          "Erreur de tir : −1 PV et bateaux déjà coulés réinitialisés",
          "+2 000 points et éveil du Défenseur de la Réserve"
        ],
        alert: {
          label: "Tir raté = −1 PV et bateaux réinitialisés",
          desc: "La carte [21, 17] tire en premier, puis alternance avec [19, 15]. Toute erreur réinitialise les bateaux déjà coulés et retire 1 PV au raid.",
          danger: true
        },
        keyMechanics: [
          {
            label: "Grilles 4x3 jumelles",
            desc: "Deux cartes nautiques connectées où chaque position de navire doit être neutralisée."
          }
        ],
        strategy: [
          "Utilisez l'outil Bateaux intégré à l'étape (Aile 1) pour noter instantanément les 6 navires.",
          "Annoncez vos coordonnées en vocal ou via le canal groupe."
        ],
        proTips: [
          "Les coordonnées des bateaux changent à chaque nouvelle instance de raid."
        ]
      },
      {
        id: "sanctuaire-step-2",
        floor: "Aile 2",
        title: "Cour d'Éphèdre & L'Échiquier",
        bossName: "Énigme des 4 Pièces",
        coords: "[12, 14]",
        travelCommand: "/travel 12,14",
        primaryImage: "/images/guides/sanctuaire/108-93tour.jpg",
        summary: "Noter les 4 pièces illuminées en vert dans la Réserve (grille A1..K11), puis engager le combat d'échecs à 4 joueurs en Cour d'Éphèdre.",
        bullets: [
          "Parler à Belladone en Cour d'Éphèdre [12, 14]",
          "Relever les 4 pièces illuminées en vert dans la Réserve",
          "Noter les cases exactes (Tour B., Tour N., Fou B., Fou N.)",
          "Défier Belladone à 4 joueurs (obligatoire) en Cour d'Éphèdre : Fous en diagonale, Tours en ligne",
          "Positionner ses personnages sur les cases identiques aux pièces",
          "+2 000 points et éveil de la Sentinelle de la Cour"
        ],
        alert: {
          label: "Mauvais placement = défaite et −1 PV par personnage",
          desc: "Cliquer sur une pièce rouge dans la Réserve ne coûte rien. Au bout des 4 tours de Belladone, un mauvais placement perd le combat : −1 PV par personnage engagé (4 joueurs obligatoires).",
          danger: true
        },
        keyMechanics: [
          {
            label: "Grille d'échecs 11x11",
            desc: "De A1 à K11. Chaque personnage doit reproduire la case de la pièce correspondante."
          }
        ],
        strategy: [
          "Renseignez les 4 coordonnées dans l'outil Échecs intégré à l'étape avant de lancer le combat."
        ],
        proTips: [
          "Attribuez une pièce précise à chaque joueur du quatuor pour éviter les confusions."
        ]
      },
      {
        id: "sanctuaire-step-3",
        floor: "Aile 3",
        title: "Ouvrage Monochrome & Piédestaux",
        bossName: "Énigme des Fleurs en Papier",
        coords: "[11, 21]",
        travelCommand: "/travel 11,21",
        primaryImage: "/images/guides/sanctuaire/153-123fleurcamp.jpg",
        summary: "Relever les 2 objets sur chaque piédestal I à IV dans le Clos ([11,21] et [12,20]), puis activer les 4 fleurs en papier dans l'Ouvrage Monochrome ([21,7] à [23,9]) pour obtenir la couleur.",
        bullets: [
          "Piédestaux : I et III en [11,21], II et IV en [12,20] (2 objets par piédestal, 8 au total)",
          "Clos des Protecteurs : croix [11,19] (N), [10,20] (O), [12,20] (E), [11,21] (S) — statue centrale en [11,20]",
          "Ouvrage Monochrome : 8 maps-objets ([21,7] Crayon → [23,9] Lanterne) — activer la fleur de l'objet choisi pour chaque piédestal dans l'ordre I → II → III → IV",
          "Mauvaise fleur : flash rouge et −1 PV ; les 4 bonnes fleurs dans l'ordre donnent la couleur (Orange, Bleu, Rouge, Vert)",
          "La couleur sert au Clos des Protecteurs (protecteur cible) et à l'obélisque de la Sentinelle de la Cour",
          "+2 000 points et éveil du Veilleur de l'Ouvrage"
        ],
        alert: {
          label: "Couleur finale indispensable",
          desc: "Notez la couleur obtenue (Orange, Bleu, Rouge, Vert) : elle sert au Clos des Protecteurs (statue + couleur) et à l'obélisque de la Sentinelle de la Cour.",
          danger: false
        },
        keyMechanics: [
          {
            label: "8 objets et 4 piédestaux",
            desc: "Crayons [21,7], Kamas [22,7], Bague [23,7], Règle [21,8], Arakne [23,8], Bobine [21,9], Bougie [22,9], Lanterne [23,9]."
          }
        ],
        strategy: [
          "Cochez les objets dans l'outil Objets intégré à l'étape au fur et à mesure de votre passage (une seule fleur par map d'objet, dans l'ordre des piédestaux)."
        ],
        proTips: [
          "Un joueur rapide peut relever les 4 piédestaux en moins de 90 secondes."
        ]
      },
      {
        id: "sanctuaire-step-4",
        floor: "Aile 4",
        title: "Clos des Protecteurs & Statues",
        bossName: "Énigme de la Miniature",
        coords: "[11, 20]",
        travelCommand: "/travel 11,19",
        primaryImage: "/images/guides/sanctuaire/157-133statues.jpg",
        summary: "Comparer les 4 vues du Clos à la miniature d'Éphèdre. Identifier la statue apparue au centre [11,20] et la couleur pour localiser le protecteur cible.",
        bullets: [
          "Comparer les 4 vues (Haut, Bas, Gauche, Droite) Clos vs Éphèdre",
          "Identifier la statue de monstre apparue au centre",
          "Sélectionner la statue et la couleur dans le solveur de l'overlay",
          "Rejoindre la coordonnée calculée et engager le bon protecteur (mauvais monstre = défaite et −1 PV par personnage)",
          "Éliminer le protecteur pour valider l'énigme (+2 000 pts)",
          "Éveil du Gardien du Clos"
        ],
        alert: {
          label: "Bon protecteur uniquement",
          desc: "Mauvais monstre (mauvaise statue ou couleur) : le combat est perdu et le raid perd 1 PV par personnage engagé. Combat à 4 joueurs maximum (solo possible).",
          danger: true
        },
        keyMechanics: [
          {
            label: "4 Protecteurs possibles",
            desc: "Fracamélia, Tritulipe, Muguégide ou Dahliane selon la table de vérité."
          }
        ],
        strategy: [
          "L'outil Statues intégré à l'étape calcule la position et fournit le bouton /travel cliquable."
        ],
        proTips: [
          "Une fois les 4 énigmes résolues, éliminez les 4 gardiens pour accumuler 20 000 points."
        ]
      },
      {
        id: "sanctuaire-guardians",
        floor: "Gardiens",
        title: "Les 4 Gardiens de Zone (20 000 pts)",
        bossName: "4 Gardiens éveillés",
        coords: "[10, 15]",
        travelCommand: "/travel 10,15",
        primaryImage: "/images/guides/sanctuaire/157-133statues.jpg",
        summary: "Après les 4 énigmes (8 000 pts), les 4 gardiens s'éveillent. Combats à 4 joueurs max ; chaque victoire rapporte 5 000 pts (20 000 pts au total) et les 4 ouvrent le Corridor du Château.",
        bullets: [
          "4 combats à 5 000 pts = 20 000 pts (28 000 avec les énigmes) ; 4 joueurs max par combat, en parallèle (16 joueurs = 4 groupes)",
          "Veilleur de l'Ouvrage : invulnérable — éliminer d'abord le monstre-statue vu au Clos ; Blindéfense (−40 % subis, indéplaçable), attire 6 PO, tape air/feu/terre",
          "Gardien du Clos : invulnérable — marcher sur les 4 glyphes correspondant aux objets qui portaient une fleur à l'Ouvrage (8 glyphes, 4 pièges) ; soins/poison Hydrose",
          "Défenseur de la Réserve : pas d'invulnérabilité — joue 2×/tour une fois ses 4 monstres morts ; +5 % dégâts infligés et subis par tour (max 10 cumuls), gros burst air/terre/feu/eau",
          "Sentinelle de la Cour : invulnérable — descendre à 1 PV l'obélisque de la couleur de l'Ouvrage (5 000 PV, +30 % dégâts subis), puis l'attirer dans son glyphe pour la rendre vulnérable"
        ],
        alert: {
          label: "Erreur de mécanique = défaite et −1 PV par personnage",
          desc: "Mauvais monstre (Veilleur), mauvais glyphe (Clos) ou mauvais obélisque (Sentinelle) : combat perdu et 1 PV par personnage engagé. Équipez une Prymune et vérifiez vos notes d'énigmes.",
          danger: true
        },
        keyMechanics: [
          {
            label: "Score rentable sans les boss finaux",
            desc: "Énigmes (8 000) + 4 Gardiens (20 000) + Corridor (2 000) = 30 000 pts avant la tour : de quoi valider une large partie de la frise sans les boss finaux."
          }
        ],
        strategy: [
          "Répartir les combats à 4 joueurs max : à 16, former 4 groupes pour affronter les 4 gardiens en parallèle.",
          "Rejoindre ensuite la porte du Corridor en [14, 18]."
        ],
        proTips: [
          "Prymune recommandée sur les 4 combats ; débuffez Blindéfense (Veilleur) et Floriforce (Sentinelle), et sortez du glyphe avant de finir votre tour."
        ]
      },
      {
        id: "sanctuaire-step-5",
        floor: "Château",
        title: "Le Corridor du Château (60 Combats)",
        bossName: "Épreuve des Protecteurs",
        coords: "[14, 18]",
        travelCommand: "/travel 14,18",
        primaryImage: "/images/guides/sanctuaire/106-87monstres.jpg",
        summary: "10 salles de 6 monstres en combat strictement solo. Monstres à 2 600 d'initiative : viser 2 601+ et finir ses tours à ≤ 4 PO ou bloquer la ligne de vue.",
        bullets: [
          "Combat strictement individuel (sans compagnon ; entièrement soigné entre chaque combat)",
          "Monstres à 2 600 d'initiative : 2 601+ fortement conseillé pour jouer en premier",
          "Finir ses tours à 4 PO ou moins du monstre, ou poser une invocation pour couper la ligne de vue",
          "Bonus des 60 monstres : +30 % vita, +20 % crit, +100 DC, +2 PA, +1 PM, +50 tacle/fuite, +2 PO, +300 Pui, bouclier 100 % niveau/fin de tour",
          "Férocité des Protecteurs : si le monstre voit un perso à > 4 PO au début de son tour, il se téléporte au contact, applique Pesanteur 2 tours + 800 dégâts et gagne 3 PA / +30 % dégâts / Intaclable 1 tour",
          "Chaque défaite déduit 1 PV au compteur de raid (20 PV max) ; à 0 PV le raid se termine et le score est remis à 0",
          "Nettoyer les 60 monstres pour déverrouiller l'accès aux deux boss (+2 000 points)"
        ],
        alert: {
          label: "Initiative 2 601+ fortement conseillée",
          desc: "Monstres à 2 600 d'initiative : sans 2 601+, ils jouent avant vous et peuvent vous tuer dès le T1. Équipez un trophée Initiative !",
          danger: true
        },
        keyMechanics: [
          {
            label: "Passif Férocité des Protecteurs",
            desc: "S'il commence son tour avec un personnage en ligne de vue à plus de 4 PO : téléport au contact, Pesanteur 2 tours, 800 dégâts, +3 PA / +30 % dégâts / Intaclable 1 tour."
          }
        ],
        strategy: [
          "Posez une invocation statique devant vous pour couper la ligne de vue si vous ne pouvez pas vous rapprocher.",
          "Avec un Dofus Nébuleux et une Prycipithon Iridescente, certaines classes peuvent éliminer le monstre en 1 tour (sinon jouer la sécurité à ≤ 4 PO).",
        ],
        proTips: [
          "Tous les membres peuvent combattre en parallèle dans des salles différentes pour aller 4x plus vite."
        ]
      },
      {
        id: "sanctuaire-step-6",
        floor: "Cryptes",
        title: "Boss 1 : La Reine Écarlate",
        bossName: "Reine Écarlate (50 000 PV)",
        coords: "[16, 20]",
        travelCommand: "/travel 16,20",
        primaryImage: "/images/guides/sanctuaire/110-95reine.jpg",
        summary: "Affrontement à 8 joueurs max. Départ en cachots (2 par cachot) : libérer via le Floracle, gérer Châtiment Royal et Exécution de l'Évadé, puis briser l'invulnérabilité de la phase 2 (Pommeau + Lame).",
        bullets: [
          "Départ 2 par cachot : éliminer les 8 monstres (ils partagent les dégâts) pour libérer tout le monde, puis soins complets",
          "Exil Impérial (Reine) : enferme 1 perso par cachot ; infliger 5 000 au Floracle (+100 % dégâts subis) pour libérer",
          "État Évadé 1 tour après libération : Exécution de l'Évadé au CaC inflige 10 % PV actuels + 2 200 feu (≈ 2 000–3 000) — garder la Reine à distance",
          "Châtiment Royal (2 tours) : 500 dans chaque élément + 200 par élément par perso en cachot, et soigne la Reine si un cachot est occupé",
          "Phase 1 : 50 000 PV, Lourde/Inérodable, 370 esquive PM ; à 1 PV elle se soigne à fond et passe en phase 2",
          "Phase 2 : focus la Volonté de la Princesse (30 000 PV, invulnérable 1 tour) puis Pommeau Enraciné et Lame Fleurie (5 500 PV chacun, invulnérables 1 tour) pour lever l'invulnérabilité",
          "Achever la Reine Écarlate (+10 000 points de raid)"
        ],
        alert: {
          label: "Danger mortel : Exécution de l'Évadé",
          desc: "Tout joueur libéré d'un cachot porte l'état Évadé 1 tour : si la Reine le touche au CaC, Exécution de l'Évadé inflige 10 % de ses PV actuels + 2 200 dégâts feu (≈ 2 000–3 000). Éloignez-le ou protégez-le !",
          danger: true
        },
        keyMechanics: [
          {
            label: "Floracle (5 000 PV)",
            desc: "Infliger 5 000 dégâts au Floracle devant le cachot pour libérer le prisonnier (il subit +100 % de dégâts et récupère ses PV ensuite)."
          },
          {
            label: "Châtiment Royal",
            desc: "Après 2 tours : 500 dégâts de chaque élément à tous, +200 par élément par personnage en cachot, et soin de la Reine par cachot occupé."
          }
        ],
        strategy: [
          "Terminer le dernier monstre des cachots avec le personnage qui joue juste après la Reine pour gagner un tour complet.",
          "Phase 1 : doser entre libérer (état Évadé) et laisser en cachot (Châtiment Royal + soin) ; baisser le Floracle à 1 PV pour libérer au bon moment.",
          "Phase 2 : focus la Volonté de la Princesse (30 000 PV) puis le Pommeau Enraciné et la Lame Fleurie pour rendre la Reine vulnérable.",
          "Maintenir la Reine à distance des Évadés (retrait PM, Enraciné, protection) ; équiper de la résistance feu."
        ],
        proTips: [
          "Impatience du Wabbit (familier légendaire) donne +5 % de dégâts finaux jusqu'à la fin du combat (effet particulier de ce combat).",
          "Le Pommeau détruit donne +5 % dégâts finaux à la Reine et la Lame +10 % critique : à gérer au bon moment.",
          "La Volonté de la Princesse n'a que 105 d'esquive PM et peu de résistances : facile à éliminer en 2 tours.",
          "La Reine se téléporte jusqu'à 6 PO et échange de place jusqu'à 5 PO ; l'état Pesanteur ne tient pas sur elle."
        ]
      },
      {
        id: "sanctuaire-step-7",
        floor: "Sommet",
        title: "Boss 2 : La Princesse Maudite",
        bossName: "Princesse Maudite (50 000 PV)",
        coords: "[18, 22]",
        travelCommand: "/travel 18,22",
        primaryImage: "/images/guides/sanctuaire/152-123fleur.jpg",
        summary: "Invulnérable en mêlée permanente. Utiliser la Fleur Maudite, esquiver la statufication LDV et délock avec 2 Incantations Florales.",
        bullets: [
          "Invulnérabilité en mêlée permanente : frappes à distance exclusivement",
          "Fleur Maudite (10 000 PV, +20 % dégâts subis) : à 1 PV elle se soigne et passe dans votre camp 2 tours complets (+300 Puissance, +10 % crit, soins 1 200/tour)",
          "Tour 2+ : ne jamais être en ligne de vue de la Princesse au début de son tour (Statue Maudite = OS au tour suivant ; un coup d'arme sur la statue libère l'allié)",
          "Phase 2 : tuer la Volonté de la Reine (30 000 PV, 10 PM, 130 esquive PM) pour stopper Lien Familial",
          "Phase 2 : marcher sur le glyphe violet de la Fleur pour obtenir Incantation Florale (10 PO, 2 PA) et l'utiliser 2 fois sur la Princesse pour lever son invulnérabilité",
          "Tempête Florale (Floraison 10) : 10 % érosion + 450 dans tous les éléments ; en phase 2 soigne 10 000 PV — appliquer Insoignable ou Leçon de Grunob",
          "Achever la Princesse Maudite à distance (+10 000 points de raid)"
        ],
        alert: {
          label: "Statufication = Mort instantanée",
          desc: "Être en vue directe de la Princesse au début de son tour vous pétrifie. OS au début du tour suivant sans libération : un allié doit donner un coup d'arme sur la statue pour annuler l'OS !",
          danger: true
        },
        keyMechanics: [
          {
            label: "Double Incantation Florale",
            desc: "En phase 2, la Fleur dans le camp ennemi pose un glyphe violet par tour (1 tour) : marcher dedans donne Incantation Florale (usage unique), à lancer 2 fois sur la Princesse pour lever son invulnérabilité."
          }
        ],
        strategy: [
          "Placez des invocations ou cachez-vous derrière les piliers pour briser la ligne de vue de la Princesse.",
          "Un personnage très mobile (ou boosté en PM) marche dans le glyphe violet puis se fait replacer par le dernier de l'initiative.",
          "Focus la Volonté de la Reine avant de retirer l'invulnérabilité (sinon Lien Familial partage les dégâts)."
        ],
        proTips: [
          "Tempête Florale se déclenche à Floraison 10 : en phase 1, la Princesse gagne environ 4 Floraison/tour si elle peut vous taper — à 6+, prévoyez la Tempête au tour suivant.",
          "Ordre d'initiative conseillé : Enu → Sadi → Élio → DPS → Panda (en dernier pour replacer l'équipe hors LdV).",
          "Allié statufié : un coup d'arme au CaC sur la statue annule l'OS avant le tour suivant de la Princesse."
        ]
      }
    ],
    safeRoutes: [
      {
        id: "ailes-sanctuaire",
        title: "Navigation des 4 Ailes",
        subtitle: "Liaisons entre les 4 salles d'énigmes et le château central",
        badge: "Parcours Énigmes",
        dangerWarning: "Chaque échec ou défaite en combat retire 1 PV au compteur de raid !",
        steps: [
          {
            stepNum: 1,
            label: "Cour Centrale",
            coords: "[10, 15]",
            command: "/travel 10,15",
            action: "Carrefour principal reliant les 4 ailes du Sanctuaire des Jardins Éternels."
          },
          {
            stepNum: 2,
            label: "Réserve de Belladone",
            coords: "[19, 15]",
            command: "/travel 19,15",
            action: "Accès à la Bataille Navale et aux échiquiers de reconnaissance."
          },
          {
            stepNum: 3,
            label: "Cour d'Éphèdre",
            coords: "[12, 14]",
            command: "/travel 12,14",
            action: "Salle du grand échiquier et des miniatures de jardins."
          },
          {
            stepNum: 4,
            label: "Ouvrage Monochrome",
            coords: "[11, 21]",
            command: "/travel 11,21",
            action: "Salle des fleurs en papier et des 6 bateaux révélateurs."
          },
          {
            stepNum: 5,
            label: "Clos des Protecteurs",
            coords: "[11, 19]",
            command: "/travel 11,19",
            action: "Jardin des stèles et comparaison des statues."
          }
        ]
      },
      {
        id: "chateau-boss",
        title: "Accès au Château & Salles de Boss",
        subtitle: "Traversée du Corridor aux 60 combats vers la Reine et la Princesse",
        badge: "Accès Boss",
        dangerWarning: "Initiative 2 601+ obligatoire dans le corridor. Les combats sont strictement solo !",
        steps: [
          {
            stepNum: 1,
            label: "Entrée du Corridor",
            coords: "[14, 18]",
            command: "/travel 14,18",
            action: "Porte centrale s'ouvrant après la chute des 4 gardiens de zone."
          },
          {
            stepNum: 2,
            label: "Crypte de la Reine Écarlate",
            coords: "[16, 20]",
            command: "/travel 16,20",
            action: "Sous-sol de la tour : combat à 8 contre la Reine Écarlate (50 000 PV)."
          },
          {
            stepNum: 3,
            label: "Sommet de la Princesse Maudite",
            coords: "[18, 22]",
            command: "/travel 18,22",
            action: "Sommet de la flèche : combat à 8 contre la Princesse Maudite (50 000 PV, distance pure)."
          }
        ]
      }
    ],
    burstOpti: {
      rules: [
        "Stratégie Autowin (optionnelle) : retrait total PM, Princesse isolée dans un coin opposé (> 16 PO)",
        "2 retraits PM 300+ (Enu + Sadi de préférence) + Éliotrope + Éclat Entravant (+30 Retrait PM)",
        "Initiative stricte : les retraits PM jouent en 1er (Enu puis Sadi), Élio ensuite, Pandawa/placeur en dernier",
        "Initiative 2 601+ corridor : fortement conseillée pour jouer avant les 60 protecteurs T1",
        "Hors LDV de la Princesse au début de son tour : esquive la statufication mortelle (OS), un coup d'arme libère la statue",
        "Anti-soin sur Tempête Florale P2 : neutralise ou réduit les 10 000 PV de soin automatique de la Princesse"
      ],
      scale: [
        { dmg: "4 Énigmes résolues", pts: "+10 000 pts", note: "Éveil des gardiens" },
        { dmg: "4 Gardiens vaincus", pts: "+20 000 pts", note: "Ouverture du Corridor" },
        { dmg: "60 Monstres corridor", pts: "+30 000 pts", note: "Accès aux boss" },
        { dmg: "Reine & Princesse KO", pts: "+50 000 pts", note: "Score Max hebdomadaire" }
      ],
      classes: [
        {
          classId: "pandawa",
          category: "Synergies conseillées",
          keySpells: "Brassage, Vulnérabilité, Karcham — bloque la Reine Écarlate au CaC loin des Évadés + placeur en dernier pour repositionner l'équipe"
        },
        {
          classId: "cra",
          category: "Synergies conseillées",
          keySpells: "DPS distance pure sur la Princesse (Tir Éloigné, flèches sans LDV) — Pluie de Flèches réduit l'esquive PM de la Princesse de 20 pts pendant 2 tours"
        },
        {
          classId: "enutrof",
          category: "Entrave PM — option Autowin",
          keySpells: "Obsolescence (−20 esquive PM / 2 tours), Maladresse, Clef de Bras (1 PM inesquivable / 2 PA), Boîte à Outils (boost PA/PM Sadida), Ruée vers l'Or, Tamisage, Pelle des Anciens, Pelle Aurifère"
        },
        {
          classId: "sadida",
          category: "Entrave PM — option Autowin",
          keySpells: "Sève Paralysante (−15 esquive PM / 3 tours), Ronce Apaisante, Feu de Brousse, Herbes Folles, Mangrove, Ronces Agressives — jouez avant l'Éliotrope"
        },
        {
          classId: "eliotrope",
          category: "Entrave PM — option Autowin",
          keySpells: "Portails pour retirer des PM à distance et frapper la Princesse depuis le coin (portée/LdV ; sans bonus de dégâts pour les alliés depuis la 3.8) — positionné juste après les deux retraits PM"
        },
        {
          classId: "ouginak",
          category: "Entrave PM — option Autowin",
          keySpells: "Mâchoire (−30 esquive PM / 2 tours) — renfort optionnel si la Princesse tient encore son esquive PM"
        },
        {
          classId: "huppermage",
          category: "DPS distance (exemples)",
          keySpells: "Volcan, Cycle Élémentaire — haute mobilité pour récupérer les glyphes violets d'Incantation Florale en Phase 2"
        },
        {
          classId: "roublard",
          category: "DPS burst (exemples)",
          keySpells: "Mur de bombes pour pulvériser le Floracle (5k HP) et les Volontés (30k HP) en un passage"
        },
        {
          classId: "iop",
          category: "Finisher Reine Écarlate",
          keySpells: "Colère de Iop, Massacre, Puissance — déclenché après destruction du Pommeau et de la Lame"
        },
        {
          classId: "feca",
          category: "Support & Protection",
          keySpells: "Rempart, Trêve, Bouclier Féca — préserve les 20 PV partagés contre Châtiment Royal"
        },
        {
          classId: "eniripsa",
          category: "Support & Soins",
          keySpells: "Soins massifs, don de PA aux retraits PM, Mot Décourageant (Insoignable) pour neutraliser Tempête Florale"
        },
        {
          classId: "zobal",
          category: "Support & Protection",
          keySpells: "Plastron, Tortoruga à distance, Masque Psychopathe pour sécuriser les 20 PV d'équipe"
        }
      ],
      keyItems: [
        {
          name: "Prymune (Gardiens)",
          desc: "Fortement conseillée sur les 4 Gardiens : aide à encaisser leur gros T1"
        },
        {
          name: "Trophée Initiative (2 601+)",
          desc: "Jouer avant les 60 protecteurs du corridor — évite l'OS dès le Tour 1"
        },
        {
          name: "Éclat Entravant",
          desc: "+30 Retrait PM pour 1 combat (obtenable auprès de l'Amateur de Guildatons au Hall de guilde) — à consommer sur les personnages retraits PM, mettre tous les points en sagesse"
        },
        {
          name: "Dofus Nébuleux",
          desc: "Bonus aux tours impairs (+20 % dégâts) : cale le burst sur les Volontés (30 000 PV) et les boss délockés"
        },
        {
          name: "Leçon de Grunob / Insoignable",
          desc: "Neutralise le soin de 10 000 PV de Tempête Florale en Phase 2 de la Princesse"
        }
      ]
    }
  }
};

/* ─── Localized Raid Data (EN) for In-Game Overlay ─── */
export const RAIDS_DATA_EN: Record<string, RaidData> = {
  gigalodon: {
    ...RAIDS_DATA.gigalodon,
    name: "The Gigalodon Abyss",
    shortName: "Gigalodon",
    zoneName: "Abyssal Chasm · World 37",
    badge: "12 Players Raid · Lvl 200",
    description: "6-floor abyssal descent to secure the 4 chest fragments and defeat the Gigalodon in 3 burst turns.",
    safeRoutes: RAIDS_DATA.gigalodon.safeRoutes?.map((route) => {
      if (route.id === "remontee-execrabe") {
        return {
          ...route,
          title: "Shortcut Floor -4 ➔ Chest (-1)",
          subtitle: "Fast deposit route via Execrabe Claw",
          badge: "Crucial Deposit",
          dangerWarning: "The 12 players must deposit their gathered resources at the chest to trigger the 10,000 pts threshold!",
          steps: route.steps.map((st) => ({
            ...st,
            label:
              st.stepNum === 1
                ? "Floor -4 Exit"
                : st.stepNum === 2
                ? "Secret Passage (Lanternfish)"
                : st.stepNum === 3
                ? "Crossing Floor -2 to -1"
                : "Arrival at Raid Chest",
            action:
              st.stepNum === 1
                ? "From boss or statues room at [9, 11], travel to [6, 10]."
                : st.stepNum === 2
                ? "Player with Claw clicks lanternfish at [6, 10]. Everyone crosses to [4, 7] (-2)."
                : st.stepNum === 3
                ? "From [4, 7], travel to [2, 7] then click access to return to Floor -1."
                : "From [4, 3], travel to [3, 2]. All 12 players empty bags at chest (>10,000 pts confirmed).",
            warning: st.warning ? "Autopilot disconnected: only player holding Execrabe Claw can open!" : undefined,
          })),
        };
      }
      if (route.id === "redescente-krakhaine") {
        return {
          ...route,
          title: "Descent to Krak'Haine (-5)",
          subtitle: "Access Abyssal Charnel to drop 4th Fragment (20%)",
          badge: "Ossuary Access",
          dangerWarning: "Careful on [12, 13]: clicking the sea bone interrupts autopilot and autofollow!",
          steps: route.steps.map((st) => ({
            ...st,
            label:
              st.stepNum === 1
                ? "Descent to Floor -2"
                : st.stepNum === 2
                ? "Shortcut Cave to -4"
                : st.stepNum === 3
                ? "Under-Lake Access to -5"
                : st.stepNum === 4
                ? "Sea Bone Transition"
                : "Diving Cage to -6",
            action:
              st.stepNum === 1
                ? "From chest [3, 2], travel to [4, 3] and climb down ladder to Floor -2."
                : st.stepNum === 2
                ? "At [4, 7], take cave bottom-right to appear directly at [6, 10] (-4)."
                : st.stepNum === 3
                ? "Travel to [9, 11], click water (statues solved) then exit bottom-right to -5."
                : st.stepNum === 4
                ? "At [12, 13], click sea bone to descend. Autopilot turns off here!"
                : "Farm Krak'Haine until 4th fragment drops (20%). Entire raid takes diving cage at [10, 14].",
            warning: st.warning ? "Resume manual control on this map to avoid mob aggros!" : undefined,
          })),
        };
      }
      return {
        ...route,
        title: "Post-Willorc Ascent",
        subtitle: "Deposit Willorc's 10,000 pts & Launch Final Encounter",
        badge: "Final Phase",
        dangerWarning: "Darkness of Willorc on your back: losing a fight teleports you up top and you lose your resources! Follow positions one by one.",
        steps: route.steps.map((st) => ({
          ...st,
          label:
            st.stepNum === 1
              ? "Willorc Defeated"
              : st.stepNum === 2
              ? "Return to Diving Cage"
              : st.stepNum === 3
              ? "Crossing -5 to Shortcut"
              : st.stepNum === 4
              ? "Lanternfish Shortcut"
              : st.stepNum === 5
              ? "Crossing Floor -2 to -1"
              : st.stepNum === 6
              ? "Arrival at Raid Chest"
              : "Launch Gigalodon",
          action:
            st.stepNum === 1
              ? "Willorc defeated ➔ Obtain 'Darkness of Willorc' (+10,000 pts at chest)."
              : st.stepNum === 2
              ? "Take diving cage back to Floor -5."
              : st.stepNum === 3
              ? "From [10, 14], go through [12, 13] (warning: sea bone cuts autopilot, resume manual!) then [9, 11] to [6, 10]. Stay lit to avoid 10-range aggros."
              : st.stepNum === 4
              ? "Claw holder clicks lanternfish at [6, 10]. Everyone crosses to [4, 7] (-2). The shortcut cuts autopilot: continue manually."
              : st.stepNum === 5
              ? "From [4, 7], travel to [2, 7] then click access to return to Floor -1."
              : st.stepNum === 6
              ? "From [4, 3], travel to [3, 2]. All 12 players empty bags at chest (Willorc relic included)."
              : "Talk to chest at [3, 2] to trigger the 3-turn Gigalodon fight!",
          warning:
            st.stepNum === 3
              ? "Resume manual control from [12, 13]: autopilot is cut, mobs aggro up to 10 cells!"
              : st.stepNum === 4
              ? "Autopilot cut on crossing: only the Execrabe Claw holder can open!"
              : undefined,
        })),
      };
    }),
    saltLocations: RAIDS_DATA.gigalodon.saltLocations?.map((loc) => ({
      ...loc,
      zoneName:
        loc.floor === "Étage -1"
          ? "Base Camp & Mining"
          : loc.floor === "Étage -2"
          ? "Moray's Lair"
          : loc.floor === "Étage -4"
          ? "Execrabe's Burrow"
          : "Abyssal Charnel",
      floor:
        loc.floor === "Étage -1"
          ? "Floor -1"
          : loc.floor === "Étage -2"
          ? "Floor -2"
          : loc.floor === "Étage -3"
          ? "Floor -3"
          : loc.floor === "Étage -4"
          ? "Floor -4"
          : "Floor -5",
    })),
    steps: [
      {
        ...RAIDS_DATA.gigalodon.steps[0],
        floor: "Floor -1",
        title: "Base Camp & Mining",
        bossName: "Clear 18 Mob Groups",
        secondaryImages: [
          { label: "Sea salt deposits", src: "/images/guides/gigalodon/27-gisement-sel.jpg" },
          { label: "Camp luminomachine", src: "/images/guides/gigalodon/18-luminomachine.jpg" },
        ],
        summary: "Base camp. Split the raid into squads of 3 to 6 (e.g. 3×4 with 12 players) to clear the 5 maps and mine sea salt.",
        bullets: [
          "18 groups with no respawn — split into squads of 3 to 6 (e.g. 3×4 with 12 players)",
          "Clear all 5 maps simultaneously (60 min timer)",
          "Mining: 4 sea salt veins ([3, 2], [2, 2], [4, 2], [3, 3])",
          "All mobs can drop the 1st key fragment (1% base, shared with the raid)",
          "Save salt reserves for upcoming bosses",
        ],
        alert: {
          label: "5,000 / 7,000 / 10,000 pts thresholds at chest",
          desc: "Krak'Haine 4th fragment: 1% below 5,000 pts, 5% between 5,000 and 7,000, 10% between 7,000 and 10,000, 20% from 10,000.",
          danger: true,
        },
        strategy: [
          "Split the raid into squads of 3 to 6 players (e.g. 3×4 with 12) upon entry.",
          "Mine the 4 sea salt veins at [3, 2], [2, 2], [4, 2] and [3, 3].",
          "Conserve salt: luminomachine starts at Level 4.",
          "Take the exit to Floor -2 at [4, 3].",
        ],
        proTips: [
          "NPC merchant sells healing potions (no trading between players).",
          "Do not attempt the '100 Salts' achievement during a score run (100 salts shown = that much salt not spent on light).",
        ],
      },
      {
        ...RAIDS_DATA.gigalodon.steps[1],
        floor: "Floor -2",
        title: "Boss 1: Abyssal Moray",
        bossName: "Moray (51,000 HP)",
        secondaryImages: [
          { label: "Corner lock technique", src: "/images/guides/gigalodon/58-placement-blocage-mureine.jpg" },
          { label: "Lair access (central pit)", src: "/images/guides/gigalodon/44-position-mureine.jpg" },
        ],
        summary: "Colossal eel (51,000 HP). Accompanied by 3 normal mobs: Madrepore, Kokayou, and Leviatank.",
        bullets: [
          "Dark Thoughts: aim for Light Level 4 before engaging (Level 1 = +100% HP / +500 Power, Level 0 = +200% HP / +1,000 Power / +2 MP)",
          "Kill the 3 normal monsters first (Madrepore, Kokayou, Leviatank)",
          "Disperssssion 700 water at 10 Range no LoS 2×/turn → summons a Moray in melee with the target (+100 Power per living Moray at turn start)",
          "Corroside (Moray) 400 fire + stackable state: +250 fire lifesteal per damage line taken (10× max/turn) · Killing a Moray removes Corroside within a 2-cell circle (Antidote)",
          "Cuirage 800 air + 2,000 shield (2 turns) to aligned Morays · Triplicité 1,150 earth at 1 Range",
          "Panda/tank lock: pin the Moray into a corner behind its own Morays (6 MP, 264 MP Dodge, 230 Escape)",
          "Victory = 2nd key fragment + Moray Unit (1,000 chest points) + ≥ 1 Depth Salt per player",
        ],
        alert: {
          label: "Level 4 Light strongly recommended",
          desc: "Recharge the Luminomachine at [4, 5] or [2, 7] to Level 4 before starting combat! At Level 1 (newly unlocked floor), the Moray already has +100% HP and +500 Power.",
          danger: true,
        },
        strategy: [
          "Panda lock: corner the Moray behind 2 summons or obstacles.",
          "Keep the Moray at range (> 10 Range), or remove its MP / tackle it (264 MP Dodge, 230 Escape).",
          "Eliminate the 3 normal monsters, then burst the Moray.",
          "Descend to Floor -3 via access at [2, 7].",
        ],
        proTips: [
          "Equip Water and Earth resistance gear on the contact tank.",
          "MP reduction largely neutralizes its mobility.",
        ],
      },
      {
        ...RAIDS_DATA.gigalodon.steps[2],
        floor: "Floor -3",
        title: "Drowned Cliff & Luminarium",
        bossName: "Lanternfish Puzzle",
        secondaryImages: [
          { label: "Cascade lighting method", src: "/images/guides/gigalodon/65-methode-solution-luminarium.jpg" },
        ],
        summary: "Luminarium cave. Puzzle on a vertical wall (4x4 lanternfish grid). Zero combat, safe zone.",
        bullets: [
          "100% safe zone: no monsters, no salt to spend",
          "Designate a single player to manipulate the wall grid (30 seconds is enough)",
          "Lights Out logic: each click toggles the fish and its 4 neighbors",
          "Cascade method: click on the row below to light up unlit lamps above",
          "As soon as the wall collapses, advance to Floor -4",
        ],
        alert: {
          label: "Only 1 player clicks the wall",
          desc: "All other players stand back: several people clicking at the same time may cancel your clicks!",
          danger: false,
        },
        strategy: [
          "All players stand back, one player solves the wall grid.",
          "Cascade: Row 1 unlit ➔ click Row 2.",
          "Row 2 unlit ➔ click Row 3 · Row 3 ➔ click Row 4.",
          "Adjust Row 4 corners to illuminate the whole board.",
          "Cross over to Floor -4 once the wall opens.",
        ],
        proTips: [
          "Refer to the integrated solution image if the board gets stuck.",
          "Do not recharge any machines here: save salt for Execrabe and Willorc.",
        ],
      },
      {
        ...RAIDS_DATA.gigalodon.steps[3],
        floor: "Floor -4",
        title: "Boss 2: Execrabe's Burrow",
        bossName: "Execrabe (100,000 HP)",
        secondaryImages: [
          { label: "Under-lake puzzle statues", src: "/images/guides/gigalodon/89-statues-enigme-execrabe.jpg" },
          { label: "Shortcut opening at [6, 10]", src: "/images/guides/gigalodon/95-ouverture-raccourci.jpg" },
        ],
        summary: "Massive crustacean with 4 appearances. Memorization of the 4 forms required to activate the statues under the lake.",
        bullets: [
          "100,000 HP, Unmovable · Thresholds 80/60/40/20k, 4-form order RANDOM every raid",
          "Per-threshold effects: Shell +5,000 shield · Urchin 20% reflect · Pearl -63 Range 2 turns · Squid 10-cell pull",
          "Bisque 950 (element/zone per form) · Canopince 600 water/air melee · Encornage 850 earth + 7 push",
          "Record the order of the 4 elemental forms at HP thresholds (Shell, Urchin, Pearl, Squid)",
          "Statues under the lake at [9, 11]: -1,000 pts per mistake and sequence resets (score can become negative!)",
          "Level 4 Light strongly recommended (Luminomachines [5, 11] and [8, 11]) — 5 companion mobs",
          "Execrabe Claw: guaranteed drop to open major shortcut at [6, 10]",
          "Return to chest to deposit relics before -5 (strongly recommended: score raises 4th fragment drop to 5 / 10 / 20%)",
        ],
        alert: {
          label: "Record form order & -1,000 pts/mistake",
          desc: "Record the 4 forms using the pad below. Any mistake under the lake at [9, 11] deducts 1,000 points from the raid!",
          danger: true,
        },
        strategy: [
          "Eliminate the 5 companion mobs while draining Execrabe's MP.",
          "Record the form order as phases change using our pad.",
          "After victory: click water at [9, 11] and activate the 4 statues in exact order.",
          "Player holding the Claw clicks the lanternfish at [6, 10] to open shortcut.",
          "Head back up to the chest to deposit relics (recommended before -5: raises 4th fragment drop rate).",
        ],
        proTips: [
          "Execrabe has only 64 MP dodge: MP drain completely neutralizes it.",
          "Statues around the combat map illuminate in blue at each threshold.",
        ],
      },
      {
        ...RAIDS_DATA.gigalodon.steps[4],
        floor: "Floor -1",
        title: "Strategic Deposit at Chest",
        bossName: "10k Threshold Validation",
        summary: "Recommended return to chest before Floor -5. Krak'Haine 4th fragment rate goes from 1% (< 5,000 pts) to 5% (5,000–7,000), 10% (7,000–10,000), then 20% (≥ 10,000).",
        bullets: [
          "No player trading allowed: each player deposits their own loot at the chest (others can start farming Floor -5)",
          "Resources to bank: Moray (1,000) + Execrabe (5,000) + ores (Quartz 2 → Onyx 30) = ≥ 10,000 pts — Depth Salt scores no points",
          "4th fragment drop tiers on Krak'Haine (-5): 5% from 5,000 pts, 10% from 7,000, 20% from 10,000",
          "Safe route: [6, 10] ➔ [4, 7] ➔ /travel 2,7 ➔ /travel 3,2",
          "Descend back to Floor -5 once the 10,000 threshold is confirmed",
        ],
        alert: {
          label: "Deposit at chest before Floor -5",
          desc: "No trading between players! Each character deposits their own resources to secure score and raise the 4th fragment drop (1% → 5 / 10 / 20%).",
          danger: true,
        },
        strategy: [
          "Take shortcut at [6, 10] ➔ [4, 7] ➔ /travel 2,7 ➔ /travel 3,2.",
          "Concerned players click the chest and deposit their resources (bosses + ores).",
          "Check the reached tier in the UI (5,000 / 7,000 / 10,000 points).",
          "Head back down to Floor -5 via the shortcut.",
        ],
        proTips: [
          "Without this threshold, you risk running out the 60-minute timer on Krak'Haine mobs.",
          "Restock potions from the NPC merchant if needed.",
        ],
      },
      {
        ...RAIDS_DATA.gigalodon.steps[5],
        floor: "Floor -5",
        title: "Abyssal Charnel: Krak'Haine",
        bossName: "Collect 4th Fragment",
        summary: "Giant bones zone. The 4th fragment only drops from Krak'Haine; the rate depends on banked score (1% up to 5 / 10 / 20%).",
        bullets: [
          "Farm Krak'Haine packs in squads (fast respawn, 1 to 20 fights depending on rate)",
          "Shared with the whole raid: once a team gets the fragment, every member receives it (alteration)",
          "Only one group on this floor has no Krak'Haine: map [12, 14] (favour packs with 2 Krak'Haine)",
          "Trap on map [12, 13]: clicking the sea bone breaks autopilot and autofollow — take manual control",
          "Once all 4 fragments are secured: gather everyone at [10, 14]",
          "Take diving cage at [10, 14] down to Floor -6",
        ],
        alert: {
          label: "Trap on [12, 13]: autopilot disconnect",
          desc: "On [12, 13], clicking the sea bone disables autopilot and autofollow! Navigate manually.",
          danger: true,
        },
        strategy: [
          "Engage Krak'Haine packs in groups of 4.",
          "Check character alteration 'Fourth Key Fragment'.",
          "Regroup the raid at [10, 14] once secured.",
          "Take the diving cage to Floor -6.",
        ],
        proTips: [
          "Salt deposits: [11, 14], [12, 14], [12, 13], [11, 13].",
          "Krak'Haine mobs respawn rapidly: chain fights without pause.",
        ],
      },
      {
        ...RAIDS_DATA.gigalodon.steps[6],
        floor: "Floor -6",
        title: "Boss 3: Willorc's Deepshade",
        bossName: "Willorc (62,000 HP)",
        secondaryImages: [
          { label: "Panda Cheese: corner isolation", src: "/images/guides/gigalodon/116-blocage-willorque-pandawa.jpg" },
          { label: "Willorc map in darkness", src: "/images/guides/gigalodon/108-map-willorque-sombre.jpg" },
        ],
        summary: "Rooted boss (62,000 HP), ALONE on map [11, 16]. Permanent complete darkness (aggro 10 Range / 5 s). Zero mobs, 10 unkillable lanternfish.",
        bullets: [
          "Immediate aggro at 10 Range within 5 seconds in the dark (enter grouped and ready)",
          "Boss alone: 0 mobs, 10 lanternfish (550,000 HP, 200% resists, unkillable) — 4 lit at start",
          "43,400 HP threshold = Random Fish: every lantern goes out, Light Count 0% → Dark Chant ~1,400 + Enough of That (10 MP, stealth)",
          "Light Count +10% per lit lantern · 100% = −20% resistance for 1 turn · Lit lantern within 3 Range heals 20% max HP · Extinguished within 3 Range deals 20% current HP neutral damage",
          "Pandawa strongly recommended: carry Willorc into a corner with no lantern within 3 Range and lock him with 2 melee characters (or 4 around him without a Pandawa)",
          "Cornered away from lanterns: no 20% heal, Enough of That has no effect (rooted); Dark Chant ~1,400 remains tankable",
          "Focus 100% DPS on boss (ignore lanterns) ➔ Relic +10,000 pts",
        ],
        alert: {
          label: "Panda Cheese: corner Willorc",
          desc: "Carry Willorc into a corner with no lantern within 3 Range and lock him in melee: no 20% heal, Enough of That neutralized; at 43,400 HP, Dark Chant rises to ~1,400 (tankable).",
          danger: true,
        },
        strategy: [
          "Enter ready on map [11, 16] to handle immediate aggro.",
          "Pandawa: carry Willorc into a corner far from lanterns and lock him in melee (2 characters, or 4 around him without a Pandawa).",
          "Melee contact with fire resistance; rest of the raid at range (Dark Chant reaches 10 Range).",
          "After victory: return to chest (-1) via the detailed route below, deposit relic (+10,000 pts) and engage Gigalodon!",
        ],
        proTips: [
          "Game setting: 'Show entities in foreground' to target Willorc easily in darkness.",
          "Immune to Dark Thoughts: zero salt required in this fight.",
          "Without a Pandawa: surround Willorc with 4 characters and apply a healing reduction debuff.",
        ],
      },
      {
        ...RAIDS_DATA.gigalodon.steps[7],
        floor: "Hub -1",
        title: "Final Encounter: The Gigalodon",
        bossName: "Gigalodon (3-Turn Burst)",
        secondaryImages: [
          { label: "Hitbox & Amer Teeth", src: "/images/guides/gigalodon/125-glyphe-hitbox-gigalodon.jpg" },
          { label: "Catch zone (in front of maw)", src: "/images/guides/gigalodon/127-zone-attrapage-gigalodon.jpg" },
          { label: "Gigarâle area example (3 Range)", src: "/images/guides/gigalodon/131-sort-gigarale-exemple-zones.jpg" },
          { label: "Ultrasplash spell (lateral cones)", src: "/images/guides/gigalodon/130-sort-ultrasplash.jpg" },
          { label: "Finturn spell (7-cell knockback)", src: "/images/guides/gigalodon/129-sort-tournageoire.jpg" },
        ],
        summary: "Timed 3-turn burst phase launched from the chest (-1). Automatic victory on Turn 4 via Gigalodoom. Goal: max burst damage to cap the score (+15,000 pts)!",
        bullets: [
          "3 turns only (+ 3-min prep): automatic victory on Turn 4 via Gigalodoom",
          "Boss plays 2×/turn (start + mid-turn) · Maxquale 500 air infinite Range no LoS 5×/turn",
          "Never stand on the 3 melee cells in front of the maw: swallowed next turn; if nobody steps on the black glyph, spat out (80% current HP earth), otherwise OS of the swallowed character",
          "Diagonal placement: dodges Ultrasplash cones (700 water); stay away from pool edges to avoid Finturn (700 earth + 7-cell knockback)",
          "Keep at least 3 cells between allies: Gigarumble bounces at ≤2 Range (700 earth)",
          "Pure single-target: AoE spells only hit the hitbox once",
        ],
        alert: {
          label: "Three vital survival rules",
          desc: "Diagonals · 3 cells apart between allies · Never in front of the maw (black glyph = OS of the swallowed character if an ally steps on it).",
          danger: true,
        },
        strategy: [
          "Turn 1: Diagonal spacing, Nebulous active (+20% odd turns), apply vulnerabilities/boosts (Pandawa Brewing/Vulnerability, Iop Slaughter/Power, Sram Death Mark, Thanathena).",
          "Turn 2: Prepare debuffs and boosts, keep 3-cell spacing.",
          "Turn 3: Unleash maximum single-target burst with Nebulous (+20% odd turns, Wrath/heavy cooldowns) before Gigalodoom on Turn 4.",
          "Turn 4: Gigalodoom triggers automatic victory.",
        ],
        proTips: [
          "Do not waste AP on defensive shields: pump 100% into single-target burst.",
        ],
      },
    ],
    burstOpti: {
      rules: [
        "Strict diagonals: dodge Ultrasplash cones (700 water) and stay away from pool edges (Finturn)",
        "3-cell spacing between allies: Gigarumble bounces at ≤2 Range (700 earth)",
        "No player in front of the maw: the 3 melee cells expose you to being swallowed + black glyph (OS of swallowed character if an ally steps on it)",
        "Pure single-target: AoE spells only hit the hitbox once",
      ],
      scale: [
        { dmg: "10,000 dmg", pts: "+1,000 pts", note: "Safety net" },
        { dmg: "20,000 dmg", pts: "+2,000 pts", note: "Safety net" },
        { dmg: "40,000 dmg", pts: "+3,000 pts", note: "Safety net" },
        { dmg: "70,000 dmg", pts: "+4,000 pts", note: "Safety net" },
        { dmg: "100,000 dmg", pts: "+5,000 pts", note: "Discovery" },
        { dmg: "130,000 dmg", pts: "+6,000 pts", note: "Progression" },
        { dmg: "160,000 dmg", pts: "+7,000 pts", note: "Progression" },
        { dmg: "200,000 dmg", pts: "+8,000 pts", note: "Progression" },
        { dmg: "250,000 dmg", pts: "+9,000 pts", note: "Coordination" },
        { dmg: "300,000 dmg", pts: "+10,000 pts", note: "Milestone" },
        { dmg: "400,000 dmg", pts: "+11,000 pts", note: "Milestone" },
        { dmg: "500,000 dmg", pts: "+12,000 pts", note: "Optimized" },
        { dmg: "600,000 dmg", pts: "+13,000 pts", note: "Milestone" },
        { dmg: "800,000 dmg", pts: "+14,000 pts", note: "Milestone" },
        { dmg: "1,000,000 dmg", pts: "+15,000 pts", note: "Max bonus score" },
      ],
      classes: [
        { classId: "pandawa", category: "Cited by DofusNoobs", keySpells: "Brewing, Vulnerability (Gigalodon cannot be moved)" },
        { classId: "iop", category: "Cited by DofusNoobs", keySpells: "Wrath T3 synced with Nebulous, Slaughter, Power" },
        { classId: "eliotrope", category: "Cited by DofusNoobs", keySpells: "4-portal network (range/LoS; damage bonus exclusive to Eliotrope since 3.8)" },
        { classId: "huppermage", category: "Cited by DofusNoobs", keySpells: "Volcano Earth/Fire, Elemental Cycle" },
        { classId: "forgelance", category: "Viable alternatives (outside reference guides)", keySpells: "Lunge, Lake Spear, Eclipse, Red Windmill (fast AoE mob clearing across floors -1 to -5)" },
        { classId: "ecaflip", category: "Viable alternatives (outside reference guides)", keySpells: "Fate of Ecaflip, Playful Claw, Misfortune, high critical burst on Turn 3" },
        { classId: "sacrieur", category: "Viable alternatives (outside reference guides)", keySpells: "Torment, Punishment under Suffering 10, Outburst, single-target finisher" },
        { classId: "cra", category: "Viable alternatives (outside reference guides)", keySpells: "Tactical beacon, Destructive & Loaded Arrow" },
        { classId: "enutrof", category: "Viable alternatives (outside reference guides)", keySpells: "Decadence (+power/AP), Clumsiness (-MP), Pull Out (keep Corruption as last resort)" },
        { classId: "sram", category: "Cited by DofusNoobs", keySpells: "Death Mark (+20% damage taken), Cut-Throat" },
        { classId: "zobal", category: "Cited by DofusNoobs", keySpells: "Transfiguration, Psychopath Mask, Furia" },
        { classId: "ouginak", category: "Cited by DofusNoobs", keySpells: "Quarry, Relentlessness, Prey" },
      ],
      keyItems: [
        { name: "Nebulous Dofus (T1 & T3 +20%)", desc: "Odd-turn bonus: active Turn 1 and Turn 3 (+20% damage)" },
        { name: "Judgment of Thanathena (+4%/hit)", desc: "Legendary weapon: +4% damage taken per hit (stacks)" },
        { name: "Mono-element trophies & Vulbis", desc: "Maximizes flat element stats and movement range" },
      ],
    },
  },
  "jardin-eternel": {
    ...RAIDS_DATA["jardin-eternel"],
    name: "Eternal Gardens Sanctuary",
    shortName: "Sanctuary",
    zoneName: "Eternal Gardens Sanctuary",
    badge: "16 Players Raid · Lvl 200",
    description: "Cooperative guild raid with 20 shared HP: 4 interconnected wings, 4 area guardians, 60 corridor solo fights, Scarlet Queen and Cursed Princess.",
    safeRoutes: [
      {
        id: "ailes-sanctuaire",
        title: "4 Wings Navigation",
        subtitle: "Routes between the 4 puzzle rooms and the central castle",
        badge: "Puzzle Path",
        dangerWarning: "Each failure or defeat in combat costs 1 HP on the raid counter!",
        steps: [
          {
            stepNum: 1,
            label: "Central Courtyard",
            coords: "[10, 15]",
            command: "/travel 10,15",
            action: "Main crossroads connecting the 4 wings of the Eternal Gardens Sanctuary.",
          },
          {
            stepNum: 2,
            label: "Belladonna's Reserve",
            coords: "[19, 15]",
            command: "/travel 19,15",
            action: "Access to Naval Battle and scouting chessboards.",
          },
          {
            stepNum: 3,
            label: "Ephedra's Courtyard",
            coords: "[12, 14]",
            command: "/travel 12,14",
            action: "Room of the grand chessboard and garden miniatures.",
          },
          {
            stepNum: 4,
            label: "Monochrome Work",
            coords: "[11, 21]",
            command: "/travel 11,21",
            action: "Room of paper flowers and the 6 revealing boats.",
          },
          {
            stepNum: 5,
            label: "Protectors Enclosure",
            coords: "[11, 19]",
            command: "/travel 11,19",
            action: "Garden of steles and statue comparisons.",
          },
        ],
      },
      {
        id: "chateau-boss",
        title: "Castle & Boss Rooms Access",
        subtitle: "Traversing the 60-fight Corridor to the Queen and Princess",
        badge: "Boss Access",
        dangerWarning: "2,601+ Initiative mandatory in the corridor. Fights are strictly solo!",
        steps: [
          {
            stepNum: 1,
            label: "Corridor Entrance",
            coords: "[14, 18]",
            command: "/travel 14,18",
            action: "Central gate opening after the fall of the 4 zone guardians.",
          },
          {
            stepNum: 2,
            label: "Scarlet Queen Crypt",
            coords: "[16, 20]",
            command: "/travel 16,20",
            action: "Tower basement: 8-player fight against the Scarlet Queen (50,000 HP).",
          },
          {
            stepNum: 3,
            label: "Cursed Princess Spire",
            coords: "[18, 22]",
            command: "/travel 18,22",
            action: "Spire summit: 8-player fight against the Cursed Princess (50,000 HP, pure range).",
          },
        ],
      },
    ],
    steps: [
      {
        ...RAIDS_DATA["jardin-eternel"].steps[0],
        floor: "Wing 1",
        title: "Belladonna's Reserve & Naval Battle",
        bossName: "6 Paper Boats Puzzle",
        summary: "Naval battle across 2 maps [19, 15] and [21, 17]. 1 player in the Work reveals the 6 boats, gunners coordinate the cannonballs.",
        bullets: [
          "1 player in the Work clicks on the 6 paper boats",
          "2 players on naval grids at [19, 15] and [21, 17]",
          "Map [21, 17] initiates the firing sequence",
          "Combine letter (A to D) and number (1 to 3) to fire",
          "Sink the 3 boats on each map (6 total)",
          "Wrong shot: −1 HP and already sunk boats reset",
          "+2,000 points and awakens the Reserve Defender",
        ],
        alert: {
          label: "Wrong shot = −1 HP and boats reset",
          desc: "Map [21, 17] fires first, then alternates with [19, 15]. Any mistake resets already sunk boats and deducts 1 raid HP.",
          danger: true,
        },
        strategy: [
          "Use the Boats tool built into the step (Wing 1) to immediately record the 6 ships.",
          "Call out your coordinates in voice chat or party channel.",
        ],
        proTips: [
          "Boat coordinates randomize with every new raid instance.",
        ],
      },
      {
        ...RAIDS_DATA["jardin-eternel"].steps[1],
        floor: "Wing 2",
        title: "Ephedra's Courtyard & The Chessboard",
        bossName: "4 Chess Pieces Puzzle",
        summary: "Note the 4 green illuminated pieces in the Reserve (A1..K11 grid), then initiate 4-player chess combat in Ephedra's Courtyard.",
        bullets: [
          "Talk to Belladonna in Ephedra's Courtyard [12, 14]",
          "Check the 4 green illuminated pieces in the Reserve",
          "Note exact squares (W. Rook, B. Rook, W. Bishop, B. Bishop)",
          "Challenge Belladonna with 4 players (required) in Ephedra's Courtyard: bishops move diagonally, rooks in lines",
          "Position characters on the exact tiles matching the pieces",
          "+2,000 points and awakens the Courtyard Sentinel",
        ],
        alert: {
          label: "Wrong placement = defeat and −1 HP per character",
          desc: "Clicking a red piece in the Reserve costs nothing. At the end of Belladonna's 4th turn, a wrong placement loses the fight: −1 HP per engaged character (4 players required).",
          danger: true,
        },
        strategy: [
          "Input the 4 coordinates into the Chess tool built into the step before starting combat.",
        ],
        proTips: [
          "Assign a specific piece to each member of the quartet to avoid confusion.",
        ],
      },
      {
        ...RAIDS_DATA["jardin-eternel"].steps[2],
        floor: "Wing 3",
        title: "Monochrome Work & Pedestals",
        bossName: "Paper Flowers Puzzle",
        summary: "Check the 2 objects on each pedestal I to IV in the Enclosure ([11,21] and [12,20]), then activate the 4 paper flowers in the Monochrome Work ([21,7] to [23,9]) to obtain the color.",
        bullets: [
          "Pedestals: I and III at [11,21], II and IV at [12,20] (2 objects per pedestal, 8 total)",
          "Protectors Enclosure: cross [11,19] (N), [10,20] (W), [12,20] (E), [11,21] (S) — center statue at [11,20]",
          "Monochrome Work: 8 object maps ([21,7] Pencil → [23,9] Lantern) — activate the flower of the chosen object for each pedestal in order I → II → III → IV",
          "Wrong flower: red flash and −1 HP; the 4 right flowers in order reveal the color (Orange, Blue, Red, Green)",
          "The color is used in the Protectors Enclosure (target protector) and for the Courtyard Sentry obelisk",
          "+2,000 points and awakens the Work Watcher",
        ],
        alert: {
          label: "Essential final color",
          desc: "Note the resulting color (Orange, Blue, Red, Green): it is used in the Protectors Enclosure (statue + color) and for the Courtyard Sentry obelisk.",
          danger: false,
        },
        strategy: [
          "Check off items in the Items tool built into the step as you visit each pedestal (one flower per object map, in pedestal order).",
        ],
        proTips: [
          "A fast player can check all 4 steles in under 90 seconds.",
        ],
      },
      {
        ...RAIDS_DATA["jardin-eternel"].steps[3],
        floor: "Wing 4",
        title: "Protectors Enclosure & Statues",
        bossName: "Miniature Puzzle",
        summary: "Compare the 4 Enclosure views to Ephedra's miniature. Identify the statue spawned at the center [11,20] and the color to locate the target protector.",
        bullets: [
          "Compare 4 views (Top, Bottom, Left, Right) Enclosure vs Ephedra",
          "Identify the monster statue that spawned at the center",
          "Select the statue and color in the overlay solver",
          "Reach the calculated coordinate and engage the right protector (wrong monster = defeat and −1 HP per character)",
          "Defeat the protector to validate the puzzle (+2,000 pts)",
          "Awakens the Enclosure Guardian",
        ],
        alert: {
          label: "Right protector only",
          desc: "Wrong monster (wrong statue or color): the fight is lost and the raid loses 1 HP per engaged character. Fight for up to 4 players (solo possible).",
          danger: true,
        },
        strategy: [
          "The Statues tool built into the step calculates the position and provides a clickable /travel command.",
        ],
        proTips: [
          "Once all 4 puzzles are solved, defeat all 4 guardians to accumulate 20,000 points.",
        ],
      },
      {
        ...RAIDS_DATA["jardin-eternel"].steps[4],
        floor: "Guardians",
        title: "The 4 Zone Guardians (20,000 pts)",
        bossName: "4 Awakened Guardians",
        summary: "After the 4 puzzles (8,000 pts), the 4 guardians awaken. Fights for up to 4 players; each kill grants 5,000 pts (20,000 pts total) and all 4 open the Castle Corridor.",
        bullets: [
          "4 fights worth 5,000 pts = 20,000 pts (28,000 with puzzles); 4 players max per fight, in parallel (16 players = 4 groups)",
          "Work Watcher: invulnerable — first kill the statue monster seen in the Enclosure; Blindéfense (−40% damage taken, unmovable), 6 Range pull, air/fire/earth attacks",
          "Enclosure Guardian: invulnerable — step on the 4 glyphs matching objects that carried a flower in the Work (8 glyphs, 4 traps); heals/Hydrose poison",
          "Reserve Defender: no invulnerability — plays 2×/turn once its 4 mobs die; +5% damage dealt and taken per turn (max 10 stacks), heavy air/earth/fire/water burst",
          "Courtyard Sentry: invulnerable — drop the obelisk matching the Work color to 1 HP (5,000 HP, +30% damage taken), then lure it into its glyph to make it vulnerable",
        ],
        alert: {
          label: "Mechanic mistake = defeat and −1 HP per character",
          desc: "Wrong monster (Watcher), wrong glyph (Enclosure) or wrong obelisk (Sentry): fight lost and 1 HP per engaged character. Equip a Prymune and check your puzzle notes.",
          danger: true,
        },
        keyMechanics: [
          {
            label: "Solid score without final bosses",
            desc: "Puzzles (8,000) + 4 Guardians (20,000) + Corridor (2,000) = 30,000 pts before the tower: enough to unlock most of the track without the final bosses.",
          },
        ],
        strategy: [
          "Split the 4-player-max fights: with 16 players, form 4 groups to clear all 4 guardians in parallel.",
          "Head to the Corridor entrance at [14, 18] next.",
        ],
        proTips: [
          "Prymune recommended on all 4 fights; debuff Blindéfense (Watcher) and Floriforce (Sentry), and leave the glyph before ending your turn.",
        ],
      },
      {
        ...RAIDS_DATA["jardin-eternel"].steps[5],
        floor: "Castle",
        title: "Castle Corridor (60 Fights)",
        bossName: "Protectors Trial",
        summary: "10 rooms of 6 individual solo fights. 2,601+ Initiative mandatory and end turn within 4 Range or break LoS.",
        bullets: [
          "Strictly individual solo combat (sidekicks disabled)",
          "Equip an Initiative trophy: reach 2,601+ to play first",
          "End turn within 4 Range of the monster",
          "At > 4 Range with LoS: monster gains 100% crit and doubled damage",
          "Each defeat deducts 1 HP from the raid gauge (20 HP max)",
          "Clear all 60 monsters to unlock access to both bosses",
        ],
        alert: {
          label: "2,601+ Initiative required",
          desc: "Without initiative, monsters can one-shot you on turn 1. Equip an Initiative trophy!",
          danger: true,
        },
        strategy: [
          "Summon a static entity in front of you to block line of sight if you cannot close the distance.",
          "Choose classes with high sustain or Turn 1 burst.",
        ],
        proTips: [
          "All raid members can fight in parallel in different rooms to clear 4x faster.",
        ],
      },
      {
        ...RAIDS_DATA["jardin-eternel"].steps[6],
        floor: "Crypts",
        title: "Boss 1: The Scarlet Queen",
        bossName: "Scarlet Queen (50,000 HP)",
        summary: "8-player fight: free prisoners via Floracle (5,000 HP), keep Escaped allies away from Queen melee, destroy Pommel & Blade.",
        bullets: [
          "Start in duos across 4 prison cells: kill linked mobs to open",
          "Imperial Exile: hit the Floracle (5,000 dmg) to free the captured ally",
          "Escaped state: keep the Queen away for 1 turn (lethal melee OS)",
          "Royal Retribution: free all cells before the 2-turn countdown ends",
          "Phase 2 (1 HP): eliminate Princess's Will (30,000 HP) first",
          "Destroy Rooted Pommel and Flowery Blade to dispel invulnerability",
          "Defeat the Scarlet Queen (+10,000 raid points)",
        ],
        alert: {
          label: "Lethal danger: Execution of the Escaped",
          desc: "Any player leaving a cell gets the Escaped state: if the Queen touches them in melee, they take over 3,000 damage!",
          danger: true,
        },
        strategy: [
          "Finish the last cell monster with the character acting right after the Queen to gain a full turn.",
          "Phase 1: balance freeing allies (Escaped state) against leaving them in cells (Royal Retribution + heal); lower the Floracle to 1 HP to free at the right time.",
          "Phase 2: focus the Princess's Will (30,000 HP) then Rooted Pommel and Flowery Blade to make the Queen vulnerable.",
          "Keep the Queen away from Escaped characters (MP removal, Rooted, protection); bring fire resistance.",
        ],
        proTips: [
          "Wabbit's Impatience (legendary familiar) grants +5% final damage until the end of the fight (specific to this fight).",
          "Destroying the Pommel gives the Queen +5% final damage and the Blade +10% crit: time it carefully.",
          "The Princess's Will has only 105 MP dodge and little resistance: easy to kill in 2 turns.",
          "The Queen teleports up to 6 Range and swaps up to 5 Range; Gravity does not stick on her.",
        ],
      },
      {
        ...RAIDS_DATA["jardin-eternel"].steps[7],
        floor: "Summit",
        title: "Boss 2: The Cursed Princess",
        bossName: "Cursed Princess (50,000 HP)",
        summary: "Permanent melee invulnerability. Use the Cursed Flower, break LoS to avoid petrification, and dispel invulnerability with 2 Floral Incantations.",
        bullets: [
          "Permanent melee invulnerability: ranged strikes only",
          "Cursed Flower (10,000 HP, +20% damage taken): at 1 HP it heals and joins your side for 2 full turns (+300 Power, +10% crit, 1,200 heal/turn)",
          "Turn 2+: never stay in line of sight of the Princess at the start of her turn (Cursed Statue = OS next turn; a weapon strike on the statue frees the ally)",
          "Phase 2: kill the Queen's Will (30,000 HP, 10 MP, 130 MP dodge) to stop Family Bond",
          "Phase 2: step on the Flower's purple glyph to gain Floral Incantation (10 Range, 2 AP) and cast it twice on the Princess to remove her invulnerability",
          "Floral Storm (Bloom 10): 10% erosion + 450 in all elements; in Phase 2 heals 10,000 HP — apply Incurable or Lesson of Grunob",
          "Finish the Cursed Princess at range (+10,000 raid points)",
        ],
        alert: {
          label: "Petrification = Instant Death",
          desc: "Starting your turn in direct line of sight of the Princess petrifies you. OS at the start of her next turn without a free: an ally must strike the statue with a weapon to cancel the OS!",
          danger: true,
        },
        strategy: [
          "Use summons or hide behind pillars to break line of sight with the Princess.",
          "A very mobile character (or MP-boosted) steps on the purple glyph, then gets repositioned by the last initiative character.",
          "Focus the Queen's Will before removing invulnerability (otherwise Family Bond shares damage).",
        ],
        proTips: [
          "Floral Storm triggers at Bloom 10: in Phase 1 the Princess gains about 4 Bloom per turn if she can hit you — at 6+, expect the Storm next turn.",
          "Recommended initiative order: Enu → Sadi → Elio → DPS → Panda (last to reposition squad out of LoS).",
          "Petrified ally: a melee weapon strike (CaC) on the statue cancels the OS before the Princess's next turn.",
        ],
      },
    ],
    burstOpti: {
      rules: [
        "Autowin strategy (optional): full MP removal, Princess isolated in the opposite corner (> 16 Range)",
        "2 MP removers 300+ (Enu + Sadi preferably) + Eliotrope + Hindering Shard (+30 MP Retraction)",
        "Strict turn order: MP removers act 1st (Enu then Sadi), Elio next, Pandawa/placer last",
        "Corridor 2,601+ Initiative: strongly recommended to act before the 60 protectors on Turn 1",
        "Out of Princess LoS at start of turn: avoids lethal petrification (OS), a weapon strike frees the statue",
        "Anti-heal on Floral Storm P2: negates or reduces the Princess's automatic 10,000 HP heal",
      ],
      scale: [
        { dmg: "4 Puzzles solved", pts: "+10,000 pts", note: "Guardians awaken" },
        { dmg: "4 Guardians defeated", pts: "+20,000 pts", note: "Corridor opens" },
        { dmg: "60 Corridor monsters", pts: "+30,000 pts", note: "Boss access" },
        { dmg: "Queen & Princess KO", pts: "+50,000 pts", note: "Max weekly score" },
      ],
      classes: [
        {
          classId: "pandawa",
          category: "Recommended synergies",
          keySpells: "Brewing, Vulnerability, Karcham — locks Scarlet Queen in melee away from Escaped allies + positions squad at turn end",
        },
        {
          classId: "cra",
          category: "Recommended synergies",
          keySpells: "Pure ranged DPS on the Princess (Distant Shooting, non-LoS arrows) — Plaguing Arrow lowers Princess MP dodge by 20 for 2 turns",
        },
        {
          classId: "enutrof",
          category: "MP Drain — Autowin option",
          keySpells: "Obsolescence (-20 MP dodge / 2 turns), Clumsiness, Arm Key (1 unparriable MP / 2 AP), Tool Box (boost AP/MP on Sadida), Gold Rush, Sieving, Shovel of the Ancients, Golden Shovel",
        },
        {
          classId: "sadida",
          category: "MP Drain — Autowin option",
          keySpells: "Paralyzing Sap (-15 MP dodge / 3 turns), Soothing Bramble, Bush Fire, Wild Grass, Mangrove, Aggressive Brambles — acts before Eliotrope",
        },
        {
          classId: "eliotrope",
          category: "MP Drain — Autowin option",
          keySpells: "Portals to drain MP and strike Princess safely from the opposite corner (> 16 Range, range/LoS; no ally damage bonus since 3.8)",
        },
        {
          classId: "ouginak",
          category: "MP Drain — Autowin option",
          keySpells: "Jaw (-30 MP dodge / 2 turns) — optional reinforcement to secure MP removal",
        },
        {
          classId: "huppermage",
          category: "Ranged DPS (examples)",
          keySpells: "Volcano, Elemental Cycle — high mobility to safely collect purple Floral Incantation glyphs in Phase 2",
        },
        {
          classId: "roublard",
          category: "Burst DPS (examples)",
          keySpells: "Bomb wall to melt the Floracle (5k HP) and Wills (30k HP) in a single detonation",
        },
        {
          classId: "iop",
          category: "Scarlet Queen Finisher",
          keySpells: "Iop's Wrath, Slaughter, Power — triggered once Pommel and Blade are destroyed",
        },
        {
          classId: "feca",
          category: "Support & Protection",
          keySpells: "Rampart, Truce, Feca Shield — protects shared 20 team HP against Royal Retribution",
        },
        {
          classId: "eniripsa",
          category: "Support & Healing",
          keySpells: "Raid heals, AP buff to MP drainers, Incurable debuff to negate Floral Storm 10k heal",
        },
        {
          classId: "zobal",
          category: "Support & Protection",
          keySpells: "Plastron, Tortoruga at range, Psychopath Mask to safeguard team HP",
        },
      ],
      keyItems: [
        {
          name: "Prymune (Guardians)",
          desc: "Strongly recommended on the 4 Guardians: helps tank their heavy Turn 1"
        },
        {
          name: "Initiative Trophy (2,601+)",
          desc: "Act before the 60 corridor protectors — prevents lethal turn 1 criticals",
        },
        {
          name: "Hindering Shard",
          desc: "+30 MP Retraction for 1 fight (Guildaton Collector in Guild Hall) — consume on MP drainers, full Wisdom",
        },
        {
          name: "Nebulous Dofus",
          desc: "Odd-turn bonus (+20% damage): sync burst on Wills (30,000 HP) and vulnerable boss phases",
        },
        {
          name: "Lesson of Grunob / Incurable",
          desc: "Negates or reduces the 10,000 HP heal from Floral Storm in Princess Phase 2",
        },
      ],
    },
  },
};

/**
 * Retourne les données du raid localisées selon la langue active (FR par défaut, EN).
 */
export function getLocalizedRaidData(slug: string, locale?: string): RaidData {
  if (locale === "en") {
    return RAIDS_DATA_EN[slug] || RAIDS_DATA[slug] || RAIDS_DATA.gigalodon;
  }
  return RAIDS_DATA[slug] || RAIDS_DATA.gigalodon;
}

export interface RaidBestiaryEntry {
  /** Slug `slugifyBossName` — résout via `findUnityMonsterBySlug` + `/bestiaire/<slug>`. */
  slug: string;
  name: string;
  role: "boss" | "monstre" | "invocation";
  /** Étages d'apparition (affichage). */
  floors: string;
  /** Valeur coffre de la relique (boss uniquement). */
  scorePts?: number;
  /** ID officiel du monstre Unity (assets /api/assets-dofus/monsters/${monsterId}). */
  monsterId?: number;
}

/**
 * Lot 5 — encyclopédie du raid (Gigalodon) : les 11 entités du bestiaire
 * local Unity (4 boss + 6 monstres + Murare). Structure par raid pour le
 * Jardin plus tard. Source unique : l'overlay ET la modale boss y lisent.
 */
export const RAID_BESTIARY: Record<string, RaidBestiaryEntry[]> = {
  gigalodon: [
    { slug: "mureine", name: "Mureine", role: "boss", floors: "-2", scorePts: 1000, monsterId: 8333 },
    { slug: "execrabe", name: "Exécrabe", role: "boss", floors: "-4", scorePts: 5000, monsterId: 8332 },
    { slug: "willorque", name: "Willorque", role: "boss", floors: "-6", scorePts: 10000, monsterId: 8252 },
    { slug: "gigalodon", name: "Gigalodon", role: "boss", floors: "Hub -1", monsterId: 8314 },
    { slug: "madrepire", name: "Madrépire", role: "monstre", floors: "-1, -2", monsterId: 8324 },
    { slug: "kokayou", name: "Kokayou", role: "monstre", floors: "-1, -2, -4", monsterId: 8365 },
    { slug: "leviatank", name: "Léviatank", role: "monstre", floors: "-2, -4", monsterId: 8325 },
    { slug: "calarmure", name: "Calarmure", role: "monstre", floors: "-3, -4", monsterId: 8326 },
    { slug: "ecaillon", name: "Écaillon", role: "monstre", floors: "-4", monsterId: 8327 },
    { slug: "krak-haine", name: "Krak'Haine", role: "monstre", floors: "-5", monsterId: 8328 },
    { slug: "murare", name: "Murare", role: "invocation", floors: "-2 (Mureine)", monsterId: 8334 },
  ],
};

