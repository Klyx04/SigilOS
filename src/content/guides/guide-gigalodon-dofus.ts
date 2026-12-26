export const guide = {
    slug: "raid-gigalodon-dofus-guide",
    title: "Guide du Raid : Gouffre du Gigalodon (Dofus 3)",
    description:
        "Guide du raid Gouffre du Gigalodon : préparation, jauge de lumière, strats des 3 boss, raccourci (20 % de drop) et burst final.",
    publishedAt: "2026-09-20",
    // Vraie date d'écriture (dernier commit du fichier, 27/09) : le `2026-10-02` d'origine était
    // la date de sortie du raid — un `lastmod` **futur** publié dans le sitemap et affiché
    // « mis à jour le 2 octobre » en ligne, mesuré le 29/09/2026.
    updatedAt: "2026-12-26",
    draft: false,
    body: `
        <div class="callout callout-tip">
            <strong>Raid de Guilde — Niveau 200 (8 à 12 Joueurs)</strong>
            <p>Le Gouffre du Gigalodon est une instance chronométrée de 60 minutes pour déclencher le combat final. Ce guide condensé rassemble les meilleures stratégies de guilde : réglages clients indispensables, gestion économique de la lumière, élimination des 3 boss intermédiaires, boucle de raccourci à 20% de drop et maximisation du burst sur le Gigalodon pour saturer la frise de 60 000 points.</p>
        </div>

        <div class="callout callout-info">
            <strong>🛠️ Overlay In-Game Détachable (PiP)</strong>
            <p>Pour exécuter votre raid dans les meilleures conditions, SigilOS met à disposition un overlay gratuit :</p>
            <ul>
                <li><strong>Overlay In-Game Toujours au Premier Plan (PiP) :</strong> activez l'overlay via le bouton en haut de page pour copier les positions <code>/travel</code> d'un clic et noter l'ordre des 4 formes d'Exécrabe sans alt-tab.</li>
            </ul>
        </div>

        <h2>I. Préparation & Configuration (Checklist Pré-Raid)</h2>
        <p>
            L'ouverture de l'instance s'effectue directement depuis le <strong>Hall de Guilde</strong> (Boutique de Guilde &gt; onglet Raids) par un membre détenant les permissions requises.
        </p>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/02-achat-raid-boutique.png" alt="Lancement du raid Gouffre du Gigalodon depuis la boutique" class="guide-image" />
            <span class="guide-caption">Achat et paramétrage de l'instance dans la boutique de guilde</span>
        </div>

        <table>
            <thead>
                <tr>
                    <th>Paramètre</th>
                    <th>Valeur / Règle</th>
                    <th>Impact stratégique</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Coût de lancement</strong></td>
                    <td>360 Kamas de Guilde</td>
                    <td>Rentabilisé dès l'atteinte des paliers intermédiaires de guilde.</td>
                </tr>
                <tr>
                    <td><strong>Effectif requis</strong></td>
                    <td>8 à 12 joueurs (Niveau 200)</td>
                    <td>Les combats de boss peuvent se jouer jusqu'à 12 participants en simultané.</td>
                </tr>
                <tr>
                    <td><strong>Temps imparti</strong></td>
                    <td>60 minutes (1 heure)</td>
                    <td>Le chrono ne sert qu'à déclencher le Gigalodon. Une fois engagé, le combat final peut durer au-delà.</td>
                </tr>
                <tr>
                    <td><strong>Échanges en raid</strong></td>
                    <td>Strictement interdits</td>
                    <td>Chaque joueur doit gérer ses propres consommables et ressources de drop.</td>
                </tr>
                <tr>
                    <td><strong>Plafond de score</strong></td>
                    <td>60 000 points pour la frise complète</td>
                    <td>Cumule les ressources déposées au coffre et les dégâts infligés au Gigalodon.</td>
                </tr>
            </tbody>
        </table>

        <h3>Checklist de démarrage (Les 5 réflexes obligatoires)</h3>
        <ul>
            <li><strong>Entités au premier plan :</strong> Activez l'option en jeu <em>Afficher les entités au premier plan</em> dans vos paramètres d'affichage. Sans cela, cibler Willorque derrière les 10 lanternes à l'étage -6 devient un calvaire.</li>
            <li><strong>Automatisations client :</strong> Activez l'auto-suivi de groupe, l'auto-join des combats et l'auto-prêt pour économiser de précieuses minutes sur le chrono global.</li>
            <li><strong>Consommables en amont :</strong> Prévoyez vos stocks de pain, potions d'énergie et potions de rappel avant d'entrer. Aucun échange entre joueurs n'est possible dans le Gouffre.</li>
            <li><strong>Répartition en escouades de 3 à 6 :</strong> Par exemple 3 groupes de 4 à 12 joueurs (ou 2 groupes de 4 à 8). Une répartition conseillée pour raser en parallèle les 18 packs de l'étage -1 et farmer rapidement l'étage -5 — ce n'est pas obligatoire, adaptez selon votre effectif.</li>
            <li><strong>Arbitrage des succès :</strong> Validez les challenges classiques sur les monstres et les boss. En revanche, <em>ignorez le succès « Sel » (100 sels affichés)</em> lors d'un run de score, car 100 sels affichés = autant de sel non dépensé en lumière : thésauriser et éclairer sont incompatibles sur un run chronométré.</li>
        </ul>

        <hr />

        <h2>II. Le Mécanisme de Lumière & Malus « Idées Noires »</h2>
        <p>
            Chaque étage possède un niveau de luminosité oscillant entre <strong>Intensité 4</strong> (pleine clarté) et <strong>Intensité 0</strong> (ténèbres totales). Toutes les <strong>2 minutes</strong>, l'étage perd un cran d'intensité (il faut donc 8 minutes pour plonger un étage dans le noir complet).
        </p>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/18-luminomachine.jpg" alt="Luminomachine du Gouffre du Gigalodon" class="guide-image" />
            <span class="guide-caption">Luminomachine présente à l'entrée et à la sortie de chaque étage</span>
        </div>

        <table>
            <thead>
                <tr>
                    <th>Intensité Lumineuse</th>
                    <th>Bonus des Monstres / Boss</th>
                    <th>Comportement hors combat</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Niveau 4</strong></td>
                    <td><strong>Aucun bonus</strong> (État neutre optimal)</td>
                    <td>Monstres passifs.</td>
                </tr>
                <tr>
                    <td><strong>Niveau 3</strong></td>
                    <td>+20% Vitalité, +100 Puissance</td>
                    <td>Monstres passifs.</td>
                </tr>
                <tr>
                    <td><strong>Niveau 2</strong></td>
                    <td>+50% Vitalité, +250 Puissance</td>
                    <td>Monstres passifs.</td>
                </tr>
                <tr>
                    <td><strong>Niveau 1</strong></td>
                    <td>+100% Vitalité, +500 Puissance, +1 PM</td>
                    <td>Monstres passifs.</td>
                </tr>
                <tr>
                    <td><strong>Niveau 0 (Noir complet)</strong></td>
                    <td><strong>+200% Vitalité, +1 000 Puissance, +2 PM</strong></td>
                    <td><strong>Agression automatique</strong> à 10 cases de distance en 5 secondes !</td>
                </tr>
            </tbody>
        </table>

        <div class="callout callout-tip">
            <strong>Règle d'or de gestion du Sel</strong>
            <p>Maintenez la lumière au <strong>Niveau 3</strong> sur les étages de nettoyage des monstres : le bonus accordé aux monstres (+20% PV / +100 Puissance) reste négligeable et cela économise vos sels communs. En revanche, montez au <strong>Niveau 4</strong> (ou au moins Niveau 3) juste avant d'engager la Mureine (-2) et l'Exécrabe (-4) : chaque nouvel étage démarre au Niveau 1 (+100 % PV, +500 Puissance) et le Niveau 0 monte à +200 % PV, +1 000 Puissance et +2 PM. Notez bien que Willorque (-6) et le Gigalodon ignorent totalement la mécanique d'Idées Noires.</p>
            <p><strong>Coûts cumulatifs :</strong> 0→1 = 1 sel, →2 = +3 (4), →3 = +6 (10), →4 = +10 (20 sels au total depuis 0). À l'entrée du raid la lumière est déjà au Niveau 4 ; chaque nouvel étage débloqué démarre au Niveau 1 — et le compteur de baisse tourne même si personne ne s'y est rendu (0 au bout de 2 minutes).</p>
        </div>

        <hr />

        <h2>III. Économie du Score : Dépôt au Coffre & Barème</h2>
        <p>
            Descendre dans le gouffre ne rapporte aucun point passif. Le score du raid provient uniquement des trésors minéraux et des reliques de boss <strong>déposés physiquement dans le Coffre du Raid</strong> à l'Avant-poste (-1).
        </p>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/04-coffre-du-raid.jpg" alt="Coffre du Raid à l'avant-poste" class="guide-image" />
            <span class="guide-caption">Le coffre de dépôt à l'étage -1 : sécurisez vos ressources avant le boss final</span>
        </div>

        <div class="callout callout-warning">
            <strong>Attention au wipe</strong>
            <p>Si un joueur perd un combat, il est renvoyé à l'entrée et <strong>perd l'intégralité des ressources non déposées</strong> qu'il transportait dans sa sacoche de raid ! Sécurisez toujours vos reliques via les raccourcis.</p>
        </div>

        <table>
            <thead>
                <tr>
                    <th>Type de Ressource</th>
                    <th>Nature du Drop</th>
                    <th>Valeur en Score</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Quartz / Opale / Amazonite</strong></td>
                    <td>Drop commun sur monstres (étages -1 à -3)</td>
                    <td>2 à 6 pts / unité</td>
                </tr>
                <tr>
                    <td><strong>Aventurine / Lapis / Jais / Onyx</strong></td>
                    <td>Drop commun sur monstres abyssaux (-4 à -5)</td>
                    <td>10 à 30 pts / unité</td>
                </tr>
                <tr>
                    <td><strong>Unité de Mureine</strong></td>
                    <td>Drop unique à 100% sur le boss Mureine</td>
                    <td><strong>1 000 points</strong></td>
                </tr>
                <tr>
                    <td><strong>Rancune d'Exécrabe</strong></td>
                    <td>Drop unique à 100% sur le boss Exécrabe</td>
                    <td><strong>5 000 points</strong></td>
                </tr>
                <tr>
                    <td><strong>Noirceur de Willorque</strong></td>
                    <td>Drop unique à 100% sur le boss Willorque</td>
                    <td><strong>10 000 points</strong></td>
                </tr>
            </tbody>
        </table>

        <div class="callout callout-tip">
            <strong>Altérations du Gigalodon (bonus d'équipe, taux faible et inconnu)</strong>
            <p>En drop aléatoire pendant le raid, toute l'équipe gagne jusqu'à la fin : <em>Hâte du Gigalodon</em> (+2 PA), <em>Insolence du Gigalodon</em> (+2 PM), <em>Rage du Gigalodon</em> (+50 % Critique). Attention aux prérequis de vos équipements (limites PA/PM).</p>
        </div>

        <hr />

        <h2>III-bis. Bestiaire du Gouffre (6 monstres)</h2>
        <p>
            Les monstres apparaissent au fil de la descente et accompagnent les boss. Tous subissent les Idées Noires (voir §II).
        </p>

        <table>
            <thead>
                <tr>
                    <th>Monstre</th>
                    <th>Apparition</th>
                    <th>Sorts clés</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Madrépire</strong></td>
                    <td>Étage -1</td>
                    <td>« KO'rail » 450 air (carré T3, 7 PO) · « Récidif » 550 feu + attire 4 cases (croix T4, 7 PO)</td>
                </tr>
                <tr>
                    <td><strong>Kokayou</strong></td>
                    <td>Étage -1</td>
                    <td>« Épinade » 450 terre sur lui-même (étoile T3) · « Hydrage » 400 eau en vol de vie (mêlée)</td>
                </tr>
                <tr>
                    <td><strong>Léviatank</strong></td>
                    <td>Étage -2</td>
                    <td>« Absolutte » avance de 5 cases + 325 air (cône T2, ligne 5 PO) · « Branchiche » 450 feu en ligne + glyphe 250 feu (mêlée)</td>
                </tr>
                <tr>
                    <td><strong>Calarmure</strong></td>
                    <td>Étage -3</td>
                    <td>« Armucus » bouclier 600 % du niveau (2 tours, 6 PO) · « Encornéant » 550 air (cercle T3, 6 PO)</td>
                </tr>
                <tr>
                    <td><strong>Écaillon</strong></td>
                    <td>Étage -4</td>
                    <td>« Enfourchage » repousse 3 cases + 450 feu (ligne T4, ligne 6 PO) · « Tridémence » 550 terre (cône T1, mêlée)</td>
                </tr>
                <tr>
                    <td><strong>Krak'Haine</strong></td>
                    <td>Étage -5</td>
                    <td>« Abjection » 150 × 4 éléments (ligne infinie, mêlée) · « Férosignal » -1 PM inesquivable à tous (1 tour) + 1 PM au monstre le plus proche par personnage touché</td>
                </tr>
            </tbody>
        </table>

        <hr />

        <h2>IV. Progression Étage par Étage (Stratégie & Macros /travel)</h2>

        <h3>Étage -1 : Avant-poste des explorateurs</h3>
        <p>
            Cet étage compte 5 cartes abritant 18 groupes au total. Répartissez vos 3 escouades de 4 joueurs pour vider l'ensemble des monstres en quelques minutes. Les monstres ne réapparaissent plus une fois vaincus. Récupérez le sel sur les filons et obtenez le <em>Premier fragment de clé de la cage</em> (1% de drop commun sur tous les monstres).
        </p>
        <p>Positions des Luminomachines : [3,2] et [4,3]. Gisements de sel : [3,2], [2,2], [4,2], [3,3]. Sortie vers l'étage -2 :</p>
        <pre><code>/travel 4,3</code></pre>

        <hr />

        <h3>Étage -2 : Plateau de la Mureine (Boss 1)</h3>
        <p>
            Rejoignez directement le boss au centre de la zone. Avant d'engager, montez la lumière au <strong>Niveau 4</strong> via la Luminomachine : sans cela, l'étage resté au Niveau 1 applique déjà +100 % PV et +500 Puissance (Niveau 0 : +200 % PV, +1 000 Puissance, +2 PM).
        </p>
        <pre><code>/travel 4,7</code></pre>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/46-boss-mureine.jpg" alt="Boss Mureine" class="guide-image" />
            <span class="guide-caption">La Mureine et ses invocations de Murares</span>
        </div>

        <ul>
            <li><strong>Fiche technique du Boss :</strong> 51 000 PV, 6 <img src="/assets/dofus/stats/pm.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />PM, 264 <img src="/assets/dofus/stats/esquivePM.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Esquive PM (accompagnée de 3 monstres : Madrépire, Kokayou, Léviatank).</li>
            <li><strong>Sort clé « Disperssssion » (4 PA, 1-10 PO sans ligne de vue, 2 fois/tour) :</strong> Inflige ~700 dégâts eau et invoque une <em>Murare</em> au contact de la cible (maximum 10 Murares sur le terrain).</li>
            <li><strong>« Cuirage » (5 PA, 1-7 PO sans ligne de vue) :</strong> Inflige ~800 dégâts air et applique 2 000 de bouclier (2 tours) aux Murares alignées avec la cible.</li>
            <li><strong>« Triplicité » (6 PA, mêlée uniquement) :</strong> Inflige ~1 150 dégâts terre en zone fourche de taille 4.</li>
            <li><strong>Passif « Impératrice » :</strong> La Mureine gagne +100 Puissance (1 tour, débuffable) par Murare présente au début de son tour.</li>
            <li><strong>Poison « Corroside » (Murares, jusqu'à 5 PO, 2 fois/tour) :</strong> 400 dégâts feu + état cumulable : chaque ligne de dégâts subie ajoute 250 dégâts feu en vol de vie par la Mureine (10 fois max par tour). Tuer une Murare purge l'état à 2 cases.</li>
        </ul>

        <div class="callout callout-tip">
            <strong>Deux stratégies de neutralisation de la Mureine</strong>
            <p><strong>Priorité absolue :</strong> Éliminez d'abord les 3 monstres d'accompagnement normaux (Madrépire, Kokayou, Léviatank) pour libérer les lignes de vue et respirer.<br /><strong>Stratégie A (Tacle en coin) :</strong> Le <strong><img src="/assets/dofus/classes/12.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Pandawa</strong> isole la Mureine dans un angle et la coince entre 2 de ses propres Murares ou des invocations fixes. En taclant ces deux invocations avec un personnage résistant, la Mureine est totalement paralysée et ne peut plus invoquer.<br /><strong>Stratégie B (Distance de sécurité) :</strong> Placez tous vos attaquants à plus de 10 PO de la Mureine au lancement du combat. Sans cible dans sa portée d'incantation de 10 PO, elle ne peut invoquer aucune Murare.</p>
        </div>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/58-placement-blocage-mureine.jpg" alt="Placement blocage de la Mureine" class="guide-image" />
            <span class="guide-caption">Technique de blocage en coin de la Mureine derrière ses invocations</span>
        </div>

        <p>À sa mort, la Mureine confère automatiquement le <em>Deuxième fragment de clé</em> et l'<em>Unité de Mureine</em> (1 000 pts). Empruntez la sortie vers l'étage -3 :</p>
        <pre><code>/travel 2,7</code></pre>

        <hr />

        <h3>Étage -3 : Falaise Noyée & Énigme du Luminarium</h3>
        <p>
            Rejoignez la grotte du Luminarium. C'est une safe-zone sans aucun monstre : <strong>ne dépensez aucun sel ici</strong> afin d'économiser vos réserves.
        </p>
        <pre><code>/travel 4,12</code></pre>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/62-mur-luminarium.jpg" alt="Le mur du Luminarium" class="guide-image" />
            <span class="guide-caption">Grille 4x4 des poissons-lanternes du Luminarium</span>
        </div>

        <div class="callout callout-warning">
            <strong>Règle d'or de guilde : 1 seul joueur sur le mur</strong>
            <p>Désignez <strong>un seul joueur</strong> pour manipuler la grille 4x4 de poissons-lanternes sur le mur (il faut cliquer dessus, ce n'est pas une dalle au sol !). Plusieurs joueurs qui cliquent en même temps risquent de déclencher des clics contradictoires et de vous faire perdre de précieuses minutes sur le chrono global.</p>
        </div>

        <p><strong>Méthode de résolution rapide (Chasse des lumières) :</strong></p>
        <ol>
            <li>Partez de la rangée 1 (haut) : pour chaque lanterne éteinte, cliquez sur le poisson situé directement en dessous (rangée 2).</li>
            <li>Répétez sur la rangée 2 en cliquant sur la rangée 3 pour allumer les lampes éteintes du dessus.</li>
            <li>Répétez sur la rangée 3 vers la rangée 4.</li>
            <li>Traitez les deux coins inférieurs pour finaliser l'allumage complet et ouvrir le passage vers l'étage -4.</li>
        </ol>

        <hr />

        <h3>Étage -4 : Terrier d'Exécrabe (Boss 2 & Puzzle Mémoriel)</h3>
        <p>
            Rejoignez l'antre de l'Exécrabe en [9,11]. Remontez la lumière au Niveau 4 avant d'engager le combat. L'équipe peut équiper du stuff <img src="/assets/dofus/stats/retraitPM.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />retrait PM pour faciliter la temporisation.
        </p>
        <pre><code>/travel 9,11</code></pre>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/71-boss-execrabe.jpg" alt="Boss Exécrabe" class="guide-image" />
            <span class="guide-caption">L'Exécrabe change d'élément et de morphologie à chaque seuil de PV</span>
        </div>

        <p>
            L'Exécrabe (100 000 PV, Indéplaçable, 64 <img src="/assets/dofus/stats/esquivePM.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Esquive PM : le <img src="/assets/dofus/stats/retraitPM.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />retrait PM le neutralise) change d'apparence à chaque seuil de PV (80 000 / 60 000 / 40 000 / 20 000) dans un <strong>ordre aléatoire à chaque raid</strong> — d'où la mémorisation obligatoire. Chaque forme ajoute un effet et change l'élément/zone de « Bisque » (950 dégâts, 7 PO). Autres sorts : « Canopince » (600 eau ou air, mêlée, 2 fois/tour), « Encornage » (850 terre + repousse 7 cases, ligne 2 PO).
        </p>

        <table>
            <thead>
                <tr>
                    <th>Forme Élémentaire</th>
                    <th>Élément de frappe</th>
                    <th>Symbole au sol</th>
                    <th>Effet au seuil</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Coquillage</strong></td>
                    <td>Terre</td>
                    <td>Cercle</td>
                    <td>+5 000 Bouclier (infini)</td>
                </tr>
                <tr>
                    <td><strong>Oursin</strong></td>
                    <td>Air</td>
                    <td>Étoile</td>
                    <td>Renvoie 20 % des dommages (jusqu'au changement de forme)</td>
                </tr>
                <tr>
                    <td><strong>Perle</strong></td>
                    <td>Feu</td>
                    <td>Carré</td>
                    <td>Retire 63 PO à tous pendant 2 tours (non débuffable)</td>
                </tr>
                <tr>
                    <td><strong>Poulpe</strong></td>
                    <td>Eau</td>
                    <td>Cône</td>
                    <td>Attire de 10 cases (ligne et diagonale)</td>
                </tr>
            </tbody>
        </table>

        <ul>
            <li><strong>Priorité de combat :</strong> Éliminez d'abord tous les monstres d'accompagnement, puis concentrez vos dégâts sur l'Exécrabe.</li>
            <li><strong>Mémorisation de l'ordre :</strong> Notez scrupuleusement l'ordre d'apparition des 4 formes pendant le combat (les statues autour de la carte s'illuminent en bleu à chaque transition de phase).</li>
            <li><strong>Résolution sous le lac :</strong> Après la victoire, cliquez sur le petit plan d'eau pour entrer dans la salle des statues. Le joueur désigné active les 4 statues dans l'ordre exact observé. <em>Chaque erreur inflige une pénalité sévère de -1 000 points de score au raid !</em></li>
            <li><strong>Drops obtenus :</strong> Le <em>Troisième fragment de clé</em> (partagé) et la <em>Pince d'Exécrabe</em> (obtenue par un membre de l'équipe).</li>
        </ul>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/89-statues-enigme-execrabe.jpg" alt="Statues de l'énigme d'Exécrabe" class="guide-image" />
            <span class="guide-caption">Les statues à activer dans l'ordre des seuils de PV rencontrés</span>
        </div>

        <p>Le joueur ayant obtenu la Pince d'Exécrabe active immédiatement le poisson-lanterne en [6,10] pour ouvrir le raccourci majeur vers l'étage -2 :</p>
        <pre><code>/travel 6,10</code></pre>

        <hr />

        <div class="callout callout-important">
            <strong>LE PIVOT STRATÉGIQUE DU RAID : La Boucle du Raccourci (Drop 20%)</strong>
            <p><strong>Il est fortement conseillé de remonter au coffre avant de descendre à l'étage -5.</strong> Le taux de drop du 4e fragment sur les Krak'Haine dépend de votre score déjà déposé : 1% sous 5 000 pts, 5% entre 5 000 et 7 000 pts, 10% entre 7 000 et 10 000 pts, et <strong>20% au-delà de 10 000 points</strong>.<br /><strong>Rappel crucial : aucun échange n'est possible en raid.</strong> Chaque joueur dépose son propre butin : il est conseillé de remonter au moins les reliques de Mureine (1 000 pts) et d'Exécrabe (5 000 pts), les minerais (Quartz 2 → Onyx 30 ; le Sel des profondeurs ne rapporte aucun point) et le porteur de la Pince pour ouvrir le raccourci. Le 4e fragment peut tomber en quelques combats comme en vingt selon le taux — maximiser le score augmente vos chances.</p>
        </div>

        <h3>La Séquence de Remontée & Dépôt Express</h3>
        <ol>
            <li>Depuis [6,10], empruntez le poisson-lanterne pour réapparaître à l'étage -2 en [4,7].</li>
            <li>Exécutez <pre><code>/travel 2,7</code></pre> puis <pre><code>/travel 3,2</code></pre></li>
            <li>Montez à l'échelle pour regagner l'Avant-poste (-1).</li>
            <li><strong>Les porteurs de reliques et de minerais déposent leurs trésors dans le Coffre du Raid</strong> pour sécuriser un maximum de points (≥ 10 000 idéalement).</li>
            <li>Redescendez l'échelle, puis faites <pre><code>/travel 4,3</code></pre> suivi de <pre><code>/travel 4,7</code></pre></li>
            <li>Empruntez la grotte en bas à droite pour revenir instantanément à l'étage -4.</li>
            <li>Faites <pre><code>/travel 9,11</code></pre>, cliquez sur le petit lac, puis prenez la grotte en bas à droite pour basculer à l'étage -5.</li>
        </ol>

        <hr />

        <h3>Étage -5 : Ossuaire Abyssal (Collecte du Fragment 4)</h3>
        <p>
            Grâce à votre dépôt intermédiaire à plus de 10 000 points, le taux de drop du 4e fragment sur les <em>Krak'Haine</em> est désormais de <strong>20%</strong>. Le drop est partagé pour toute la guilde : dès qu'un combat le valide, tout le raid obtient le fragment !
        </p>
        <pre><code>/travel 10,14</code></pre>

        <div class="callout callout-danger">
            <strong>Piège d'environnement sur la map [12,13]</strong>
            <p>Sur la carte [12,13], la transition vers la partie inférieure requiert de cliquer sur un os d'animal marin. Ce clic <strong>désactive brutalement l'auto-suivi et l'autopilotage</strong> de tous les suiveurs ! Prévenez vos équipiers de reprendre les commandes manuelles sur cette carte.</p>
        </div>

        <p>Une fois les 4 fragments réunis, empruntez la cage de plongée en [10,14] pour descendre au dernier sous-sol.</p>

        <hr />

        <h3>Étage -6 : Sombrefond de Willorque (Boss 3)</h3>
        <p>
            Rejoignez la salle de Willorque en [11,16]. <strong>Attention : cet étage est plongé dans une obscurité totale de Niveau 0. Willorque agresse automatiquement à 10 PO en 5 secondes !</strong> Entrez tous groupés et soyez prêts instantanément. Willorque est totalement seul sur la carte (aucun monstre, aucun orque spectre).
        </p>
        <pre><code>/travel 11,16</code></pre>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/103-boss-willorque.jpg" alt="Boss Willorque" class="guide-image" />
            <span class="guide-caption">Willorque dans l'obscurité totale du sombrefond</span>
        </div>

        <ul>
            <li><strong>Fiche technique :</strong> 62 000 PV, Enraciné (indéplaçable par les sorts classiques, mais portable par un Pandawa !), insensible aux Idées Noires.</li>
            <li><strong>Mécanique des lanternes (Light Count) :</strong> 10 poissons-lanternes intuables (4 allumés au début, 200 % résistances, 550 000 PV) : +10 % de Light Count par poisson allumé. À 100 % : Willorque perd 20 % de résistances (1 tour). À 0 % : « Sombre Chant » tape ~1 400 feu (cercle T10) et « C'est assez » donne 10 PM + invisibilité (1 tour).</li>
            <li><strong>Seuil 43 400 PV (Random Fish) :</strong> tous les poissons s'éteignent, Light Count à 0 %. Chaque sort (« C'est assez » sur lui-même, « Écholok » 950 feu jusqu'à 5 PO) bascule le poisson le plus proche de la cible : allumage ≤3 PO = soin de 20 % PV max, extinction ≤3 PO = dégâts neutres de 20 % PV actuels aux joueurs.</li>
        </ul>

        <div class="callout callout-tip">
            <strong>La Stratégie Pro « Panda Cheese » (Loin des lanternes/statues)</strong>
            <p>Ne perdez pas une seule seconde à allumer ou éteindre les lanternes ! Dès le Tour 1, le <strong><img src="/assets/dofus/classes/12.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Pandawa</strong> porte Willorque et le jette dans un coin isolé de la carte, <strong>à plus de 3 PO de toute lanterne et statue</strong>. Le Pandawa et un second combattant résistant le bloquent au contact. Le reste du raid se recule pour rester hors de portée de <em>Sombre Chant</em> et concentre 100% de ses sorts pour tomber ses 62 000 PV. Vous encaissez ainsi la <em>Noirceur de Willorque</em> (+10 000 points directs) !</p>
        </div>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/116-blocage-willorque-pandawa.jpg" alt="Blocage de Willorque par un Pandawa" class="guide-image" />
            <span class="guide-caption">Willorque isolé dans un angle par un Pandawa et un cogneur résistant</span>
        </div>

        <p>Après la victoire, remontez vers l'Avant-poste via le raccourci et <strong>déposez la relique de Willorque (10 000 pts) et tous vos minerais au coffre</strong>. Vous êtes prêts pour le combat final !</p>

        <hr />

        <h2>V. Le Boss Final : Le Gigalodon (Burst 3 Tours)</h2>
        <p>
            Le combat s'engage en parlant au Coffre du Raid à l'Avant-poste (-1). Le combat dure <strong>exactement 3 tours de jeu</strong>. Au début du Tour 4, le sort automatique <em>« Gigalodoom »</em> valide instantanément la victoire de votre équipe. L'objectif n'est pas de tuer le boss mais de <strong>lui infliger le maximum absolu de dégâts</strong> pour engranger jusqu'à +15 000 points de bonus !
        </p>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/118-boss-gigalodon.jpg" alt="Combat contre le Gigalodon" class="guide-image" />
            <span class="guide-caption">Le Gigalodon émergeant des profondeurs (hitbox large)</span>
        </div>

        <h3>Les 3 Règles de Survie Absolues (+ sort à connaître)</h3>
        <ul>
            <li><strong>Zone mortelle « Les Dents de l'Amer » :</strong> Ne commencez JAMAIS votre tour sur les 3 cases en mêlée directe devant la gueule du Gigalodon. Si vous y terminez un tour, il vous avale (tour passé) et pose un glyphe noir : si un allié marche dessus, le personnage avalé meurt sur le coup ; sinon il est recraché avec 80 % de ses PV actuels en dégâts terre.</li>
            <li><strong>Diagonales obligatoires :</strong> Positionnez vos personnages en diagonale du monstre pour esquiver les cônes d'eau latéraux (<em>Ultrasplash</em>, 700 eau) et éloignez-vous des berges pour ne pas être repoussé de 7 cases par <em>Tournageoire</em> (700 terre, cercle T6).</li>
            <li><strong>Dispersion de 3 cases minimum :</strong> Le Gigalodon lance <em>Gigarâle</em> : 700 dégâts terre à toute cible située à 2 PO ou moins d'un allié ou d'une invocation, avec propagation en chaîne. Respectez scrupuleusement 3 cases de distance entre chaque joueur.</li>
            <li><strong><em>Maxquale</em> :</strong> 500 dégâts air, portée infinie sans ligne de vue, jusqu'à 5 fois par tour (1 fois par cible) — facilement tankable, prévoyez des résistances air.</li>
            <li><strong>Double jeu :</strong> Le Gigalodon joue 2 fois par tour (début de tour + milieu, après la moitié des personnages) et ne peut pas être déplacé. Phase de préparation : 3 minutes.</li>
        </ul>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/131-sort-gigarale-exemple-zones.jpg" alt="Zones de propagation de Gigarâle" class="guide-image" />
            <span class="guide-caption">Dispersion obligatoire : respectez 3 cases d'écart minimum entre alliés pour neutraliser Gigarâle</span>
        </div>

        <h3>Barème de Conversion Dégâts &gt; Score Bonus (échelle complète)</h3>
        <table>
            <thead>
                <tr>
                    <th>Dégâts cumulés (3 tours)</th>
                    <th>Points Bonus accordés</th>
                    <th>Profil d'équipe recommandé</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td>10 000 dégâts</td>
                    <td>+1 000 points</td>
                    <td>Filet minimal</td>
                </tr>
                <tr>
                    <td>20 000 dégâts</td>
                    <td>+2 000 points</td>
                    <td>Filet</td>
                </tr>
                <tr>
                    <td>40 000 dégâts</td>
                    <td>+3 000 points</td>
                    <td>Filet</td>
                </tr>
                <tr>
                    <td>70 000 dégâts</td>
                    <td>+4 000 points</td>
                    <td>Filet</td>
                </tr>
                <tr>
                    <td>100 000 dégâts</td>
                    <td>+5 000 points</td>
                    <td>Raid découverte / équipement standard</td>
                </tr>
                <tr>
                    <td>130 000 dégâts</td>
                    <td>+6 000 points</td>
                    <td>Progression</td>
                </tr>
                <tr>
                    <td>160 000 dégâts</td>
                    <td>+7 000 points</td>
                    <td>Progression</td>
                </tr>
                <tr>
                    <td>200 000 dégâts</td>
                    <td>+8 000 points</td>
                    <td>Progression</td>
                </tr>
                <tr>
                    <td>250 000 dégâts</td>
                    <td>+9 000 points</td>
                    <td>Bonne coordination de boosts (PA / Puissance)</td>
                </tr>
                <tr>
                    <td>300 000 dégâts</td>
                    <td>+10 000 points</td>
                    <td>Palier</td>
                </tr>
                <tr>
                    <td>400 000 dégâts</td>
                    <td>+11 000 points</td>
                    <td>Palier</td>
                </tr>
                <tr>
                    <td>500 000 dégâts</td>
                    <td>+12 000 points</td>
                    <td>Compo optimisée (Vulnérabilité + amplification)</td>
                </tr>
                <tr>
                    <td>600 000 dégâts</td>
                    <td>+13 000 points</td>
                    <td>Palier</td>
                </tr>
                <tr>
                    <td>800 000 dégâts</td>
                    <td>+14 000 points</td>
                    <td>Palier</td>
                </tr>
                <tr>
                    <td><strong>1 000 000 dégâts</strong></td>
                    <td><strong>+15 000 points (Cap Max)</strong></td>
                    <td>Burst parfait (Iop, Pandawa, Crâ, Sacrieur, Nébuleux T1/T3, Vulbis)</td>
                </tr>
            </tbody>
        </table>

        <h3>Compositions Conseillées & Rôles des Classes (Cap 1M Dégâts)</h3>
        <p>
            Pour viser le plafond de <strong>1 000 000 de dégâts en 3 tours</strong> (+15 000 points de score), la composition conseillée combine un noyau de placement et d'amplification, des cogneurs monocibles purs et des synergies de boosts d'équipe. Aucune classe n'est obligatoire : adaptez ces synergies à votre effectif. DofusNoobs cite explicitement <img src="/assets/dofus/classes/12.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Pandawa, <img src="/assets/dofus/classes/8.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Iop, <img src="/assets/dofus/classes/17.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Huppermage, <img src="/assets/dofus/classes/4.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Sram, <img src="/assets/dofus/classes/14.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Zobal et <img src="/assets/dofus/classes/18.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Ouginak (<img src="/assets/dofus/classes/16.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Eliotrope en soutien de portée et de placement ; depuis la 3.8, ajout du 2 déc. 2026, le bonus de dégâts des portails est réservé à l'Éliotrope, les alliés n'en bénéficient plus) ; d'autres DPS monocibles (<img src="/assets/dofus/classes/9.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Crâ, <img src="/assets/dofus/classes/6.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Écaflip, <img src="/assets/dofus/classes/11.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Sacrieur — bourrin de mêlée —, <img src="/assets/dofus/classes/20.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Forgelance, <img src="/assets/dofus/classes/3.png" alt="" class="guide-inline-icon no-zoom" width="16" height="16" />Enutrof) restent viables mais ne sont pas des recommandations de référence.
        </p>

        <table>
            <thead>
                <tr>
                    <th>Classe</th>
                    <th>Rôle / Catégorie</th>
                    <th>Sorts Clés & Synergies</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/12.png" alt="Pandawa" class="class-icon" width="20" height="20" />
                            Pandawa
                        </span>
                    </td>
                    <td><strong>Synergie Conseillée</strong> (Soutien / Amplificateur)</td>
                    <td><em>Brassage, Vulnérabilité</em>. Le Gigalodon ne peut pas être déplacé : le Pandawa reste en soutien, applique les malus de résistance élémentaire constants et l'équipe se place en diagonale hors des 3 cases mêlée mortelles.</td>
                </tr>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/8.png" alt="Iop" class="class-icon" width="20" height="20" />
                            Iop
                        </span>
                    </td>
                    <td><strong>Synergie Conseillée</strong> (Burst T3)</td>
                    <td><em>Massacre, Colère de Iop T3, Puissance</em>. Synchronise la Colère chargée au Tour 3 avec le second pic du Dofus Nébuleux pour délivrer le coup de grâce.</td>
                </tr>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/16.png" alt="Eliotrope" class="class-icon" width="20" height="20" />
                            Eliotrope
                        </span>
                    </td>
                    <td><strong>Synergie Conseillée</strong> (Soutien portails)</td>
                    <td><em>Réseau de 4 portails, Entraide, Focalisation</em>. Redirige ses propres sorts (et ceux des alliés pour la portée et la ligne de vue) ; depuis la 3.8 (ajout du 2 déc. 2026), le bonus de dégâts des portails est réservé à l'Éliotrope — les alliés qui lancent un sort à travers un portail n'en bénéficient plus.</td>
                </tr>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/17.png" alt="Huppermage" class="class-icon" width="20" height="20" />
                            Huppermage
                        </span>
                    </td>
                    <td><strong>DPS Monocible</strong> (exemple)</td>
                    <td><em>Volcan Terre/Feu, Cycle Élémentaire, Traitement Spécial</em>. Maximise les dégâts bruts par PA et applique des débuffs de résistance supplémentaires.</td>
                </tr>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/11.png" alt="Sacrieur" class="class-icon" width="20" height="20" />
                            Sacrieur
                        </span>
                    </td>
                    <td><strong>DPS Monocible</strong> (mêlée)</td>
                    <td><em>Supplice, Punition sous Souffrance 10, Déchaînement</em>. Gros finisseur monocible ; reste hors des 3 cases mêlée mortelles du Gigalodon.</td>
                </tr>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/4.png" alt="Sram" class="class-icon" width="20" height="20" />
                            Sram
                        </span>
                    </td>
                    <td><strong>Amplificateur</strong> (optionnel)</td>
                    <td><em>Marque Mortuaire (+20% dégâts subis), Coupe-Gorge</em>. Permet d'amplifier l'ensemble des frappes de l'équipe pendant le tour de burst.</td>
                </tr>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/14.png" alt="Zobal" class="class-icon" width="20" height="20" />
                            Zobal
                        </span>
                    </td>
                    <td><strong>Amplificateur</strong> (optionnel)</td>
                    <td><em>Transfiguration, Masque Psychopathe, Furia, Plastron</em>. Boosts de dégâts de mêlée/distance et boucliers préventifs contre les rebonds de Gigarâle.</td>
                </tr>
                <tr>
                    <td>
                        <span class="inline-flex items-center gap-2 font-bold text-foreground">
                            <img src="/assets/dofus/classes/18.png" alt="Ouginak" class="class-icon" width="20" height="20" />
                            Ouginak
                        </span>
                    </td>
                    <td><strong>Amplificateur</strong> (optionnel)</td>
                    <td><em>Gibier, Acharnement, Proie</em>. Augmente les dégâts finaux reçus par le Gigalodon pour chaque attaquant.</td>
                </tr>
            </tbody>
        </table>

        <h3>Équipements & Synergies Indispensables</h3>
        <ul>
            <li><strong>Dofus Nébuleux :</strong> Très rentable sur vos DPS principaux. Le combat durant exactement 3 tours, les tours impairs (Tour 1 et Tour 3) profitent du pic de dégâts finaux (+20%), synchronisé parfaitement avec la Colère de Iop et les gros sorts monocibles.</li>
            <li><strong>Jugement de Thanathena :</strong> Arme légendaire conférant un cumul de +4% de dégâts subis à chaque coup porté. Placez les porteurs de Thanathena en début de tour pour amplifier les frappes suivantes.</li>
            <li><strong>Trophées Arcaniste / Impétueux & Dofus Vulbis :</strong> Privilégiez le mono-élément pur et la mobilité pour garantir un placement parfait à 3 cases minimum de tout allié.</li>
        </ul>

        <h3>Déroulé Tactique Tour par Tour (T1 à T3)</h3>
        <ol>
            <li><strong>Tour 1 (Préparation & Boosts) :</strong> L'équipe se place en diagonale autour du Gigalodon (qui ne peut pas être déplacé) ; le Pandawa applique Brassage et Vulnérabilité. Les soutiens posent les boosts de PA et de Puissance. Les Eliotropes configurent leur réseau de portails à distance sécurisée (portée et ligne de vue ; bonus de dégâts réservé à l'Éliotrope). Les DPS profitent du boost impair du Dofus Nébuleux (+20%) pour entamer les PV.</li>
            <li><strong>Tour 2 (Montée en Puissance & Débuffs) :</strong> Application massive des malus élémentaires (Vulnérabilité, Cycle Élémentaire, Marque Mortuaire). Préparation de la Colère de Iop et des gros sorts monocibles. Attention à bien maintenir 3 cases d'écart entre alliés contre Gigarâle.</li>
            <li><strong>Tour 3 (Burst All-In & Cap 1M) :</strong> Déclenchement de toutes les attaques maximales sous le second pic du Nébuleux (+20% finaux). Envoi de la Colère de Iop et des gros sorts monocibles (les portails n'ajoutent plus de dégâts pour les alliés depuis la 3.8). Saturez la barre de dégâts pour atteindre le cap de 1 000 000.</li>
            <li><strong>Début Tour 4 :</strong> Le sort automatique <em>« Gigalodoom »</em> s'exécute, clôture le combat et valide instantanément la victoire avec le bonus maximal de +15 000 points !</li>
        </ol>

        <hr />

        <h2>VI. Récompenses & Frise Hebdomadaire</h2>
        <p>
            Chaque semaine, votre meilleur score enregistré débloque les paliers sur la frise de guilde (les paliers vont de 1 000 à 60 000 points) :
        </p>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/133-frise-recompenses.jpg" alt="Frise des récompenses du raid Gigalodon" class="guide-image" />
            <span class="guide-caption">Frise de récompenses hebdomadaire (Paliers de 1 000 à 60 000 pts)</span>
        </div>

        <ul>
            <li><strong>Paliers (meilleur score hebdomadaire) :</strong> 1 000 · 2 000 · 5 000 · 8 000 · 13 000 · 19 000 · 27 000 · 36 000 · 45 000 · 60 000. Paliers 1-5 : <em>Coffres du Gouffre</em> (+ guildatons et XP) ; paliers 6-10 : <em>Coffres Majestueux du Gouffre</em>.</li>
            <li><strong>Coffre du Gouffre :</strong> Lueur abyssale (69 %), Aileron de Willorque / Carapace d'Exécrabe / Venin de Mureine (10 % chacun), 1 % <strong>Minilodon</strong> (familier d'apparat).</li>
            <li><strong>Coffre Majestueux :</strong> les 3 ressources boss (32,5 % chacune), 1 % Minilodon, 0,5 % par pièce de la <strong>Panoplie du Gouffre</strong> (Dorsale de Willorque, Lancepince d'Exécrabe, Visage de Mureine).</li>
            <li><strong>Guilde :</strong> 250 points d'activité par personnage participant. <strong>Une seule frise par semaine</strong> (Jardins ou Gigalodon, à choisir).</li>
            <li><strong>Classement (reset mardi 6h) :</strong> Top 1 Ornement Or + titre « Terreur des Profondeurs », Top 2 Argent, Top 3 Bronze (+ Reconnaissances et XP de guilde dégressives jusqu'au Top 100 %). Les récompenses ladder profitent à toute la guilde.</li>
        </ul>

        <div class="guide-image-container">
            <img src="/images/guides/gigalodon/136-panoplie-du-gouffre.png" alt="Panoplie du Gouffre" class="guide-image" />
            <span class="guide-caption">Équipements exclusifs de la Panoplie du Gouffre obtenus dans les coffres</span>
        </div>

        <hr />

        <h2>VII. Carte Interactive & Outils SigilOS</h2>
        <div class="callout callout-info">
            <strong>Monde 37 intégré à la Worldmap SigilOS</strong>
            <p>Retrouvez l'intégralité du Gouffre du Gigalodon sur notre <a href="/carte-du-monde">Carte Interactive Dofus HD</a> en sélectionnant le monde <em>Gouffre du Gigalodon</em> (Monde 37). Tous les boss, le raccourci de la pince, l'énigme du Luminarium et les commandes /travel y sont intégrés en accès direct !</p>
        </div>

        <p>
            Pour compléter votre entraînement, consultez notre <a href="/guides/raid-sanctuaire-jardins-eternels-dofus-guide">Guide du Sanctuaire des Jardins Éternels</a> et notre <a href="/guides/creer-gerer-guilde-dofus-2026">guide pour créer et gérer sa guilde Dofus 3</a>.
        </p>
`,
};
