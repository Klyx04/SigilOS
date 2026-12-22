export const guide = {
    slug: "creer-gerer-guilde-dofus-2026",
    title: "Créer et gérer sa guilde Dofus 3",
    description:
        "Créer et gérer une guilde Dofus 3 : création, rangs, hall, paliers × jalons, 1 890 XP, reconnaissances, Guildatons et raids (3.4–3.8).",
    publishedAt: "2026-08-02",
    updatedAt: "2026-12-22",
    draft: false,
    body: `
        <div class="callout callout-tip">
            <strong>Dofus Unity 2026 — MàJ 3.4 à 3.8</strong>
            <p>Ce guide s'appuie sur les mécaniques officielles des guildes après les mises à jour 3.4, 3.6 et 3.8 : fin du don d'XP automatique, missions hebdomadaires, 5 paliers × 4 jalons, Reconnaissances, Guildatons, Hall de guilde et raids hebdomadaires.</p>
        </div>

        <h2>I. Créer sa guilde</h2>

        <div class="flex flex-col sm:flex-row items-start gap-6 my-6 p-5 rounded-2xl bg-surface border border-border">
            <div class="flex flex-col gap-3 text-sm text-foreground leading-relaxed">
                <p>Tout commence au <strong>Temple des guildes</strong> en <strong>[0, -8]</strong> (Montagne des Craqueleurs). Le PNJ <strong>Guilda</strong> vend la <strong>Guildalogemme pour 30 000 kamas</strong>. Si vous en possédez déjà une, inutile d'en racheter. La création se finalise dans la salle suivante via le livre magique : nom, blason et couleurs.</p>
                <ul class="text-xs text-muted-foreground space-y-1 mt-2">
                    <li>• Capacité maximale : <strong>350 membres</strong></li>
                    <li>• Niveau maximum : <strong>20</strong> (soit <strong>1 890 XP cumulée</strong>)</li>
                    <li>• Plafond XP/semaine : <strong>100 points</strong> (reset chaque mardi à 7h)</li>
                </ul>
            </div>
        </div>

        <h3>Coûts et prérequis de départ</h3>
        <p>Préparez 30 000 kamas pour la Guildalogemme, une identité claire (nom, blason, devise) et au moins un objectif commun (PvM, quêtes, succès, raids ou social) pour attirer vos premières recrues. Pensez à publier ensuite votre fiche sur <a href="/guilds">l'annuaire des guildes SigilOS</a>.</p>

        <h2>II. Recruter et accueillir</h2>
        <p>Depuis l'onglet Membres, le meneur définit le mode de recrutement selon la taille et l'ambiance recherchées :</p>
        <ul>
            <li><strong>Fermé</strong> : aucune candidature visible, recrutement uniquement sur invitation directe.</li>
            <li><strong>Ouvert automatique</strong> : tout joueur éligible rejoint immédiatement via « Postuler ».</li>
            <li><strong>Ouvert manuel</strong> : candidature soumise, puis acceptée ou refusée par un membre habilité.</li>
        </ul>
        <h3>Réussir l'intégration des 7 premiers jours</h3>
        <p>Les 24 premières heures ne donnent pas encore accès aux missions hebdomadaires ni aux dons de kamas de guilde. Profitez-en pour présenter le hall, expliquer le palier actif, indiquer vos horaires de sortie et orienter la recrue vers votre <a href="/guides/gerer-discord-guilde-dofus">serveur Discord de guilde sécurisé</a>.</p>

        <h2>III. Rangs et Droits</h2>
        <p>Quatre rangs par défaut : <strong>Maître de guilde</strong>, <strong>Officier</strong>, <strong>Initié</strong> et <strong>À l'essai</strong>. Le rang « À l'essai » ne peut recevoir aucun droit. Les droits sont regroupés en <strong>5 familles</strong> :</p>

        <table>
            <thead>
                <tr>
                    <th>Famille de droits</th>
                    <th>Permissions disponibles</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Membres</strong></td>
                    <td>Recrutement, invitations, gestion des rangs et droits</td>
                </tr>
                <tr>
                    <td><strong>Activités</strong></td>
                    <td>Missions, achats, hall de guilde, raids</td>
                </tr>
                <tr>
                    <td><strong>Journal</strong></td>
                    <td>Message de guilde, informations internes</td>
                </tr>
                <tr>
                    <td><strong>Enclos</strong></td>
                    <td>Utilisation, aménagement, gestion des montures</td>
                </tr>
                <tr>
                    <td><strong>Coffre de guilde</strong></td>
                    <td>Consultation, dépôt, retrait</td>
                </tr>
            </tbody>
        </table>

        <h2>IV. Le Hall de Guilde</h2>

        <div class="my-6 rounded-2xl overflow-hidden border border-border">
            <img src="/images/guides/guilde/guild_hall.jpg" alt="Hall de guilde Dofus" class="w-full max-h-64 object-cover" />
        </div>

        <p>Chaque guilde choisit son hall parmi <strong>7 grandes villes</strong>. Changement possible à tout moment mais avec <strong>1 heure d'attente</strong> entre chaque changement. Les halls sont <strong>instanciés</strong> : seuls les membres de votre guilde se voient à l'intérieur.</p>

        <table>
            <thead>
                <tr>
                    <th>Ville</th>
                    <th>Coordonnées</th>
                    <th>Salle Marchands</th>
                    <th>Salle Entraînement</th>
                </tr>
            </thead>
            <tbody>
                <tr><td><strong>Amakna</strong></td><td>[-1, -1]</td><td>Niv. 2</td><td>Niv. 17</td></tr>
                <tr><td><strong>Astrub</strong></td><td>[1, -15]</td><td>Niv. 2</td><td>Niv. 17</td></tr>
                <tr><td><strong>Bonta</strong></td><td>[-35, -61]</td><td>Niv. 2</td><td>Niv. 17</td></tr>
                <tr><td><strong>Brâkmar</strong></td><td>[-29, 37]</td><td>Niv. 2</td><td>Niv. 17</td></tr>
                <tr><td><strong>Frigost</strong></td><td>[-76, -34]</td><td>Niv. 2</td><td>Niv. 17</td></tr>
                <tr><td><strong>Pandala</strong></td><td>[19, -26]</td><td>Niv. 2</td><td>Niv. 17</td></tr>
                <tr><td><strong>Sufokia</strong></td><td>[23, 23]</td><td>Niv. 2</td><td>Niv. 17</td></tr>
            </tbody>
        </table>

        <div class="callout callout-info">
            <strong>4 salles dans le hall</strong>
            <p><strong>Salle principale</strong> (Zaap) · <strong>Salle des missions</strong> (PNJ Homer Cenaire, expéditions) · <strong>Salle des marchands</strong> (dès niv. 2, PNJ marchands + coffre) · <strong>Salle d'entraînement</strong> (dès niv. 17, Poutch Ingball)</p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-6">
            <div class="rounded-xl overflow-hidden border border-border">
                <img src="/images/guides/guilde/guild_hall_int.png" alt="Apparences du hall de guilde" class="w-full h-40 object-cover" />
                <p class="text-xs text-muted-foreground p-3">5 apparences intérieures disponibles par hall — la façade évolue automatiquement avec le niveau de la guilde.</p>
            </div>
            <div class="rounded-xl overflow-hidden border border-border">
                <img src="/images/guides/guilde/guild_niveaux.jpg" alt="Niveaux de guilde et bonus" class="w-full h-40 object-cover" />
                <p class="text-xs text-muted-foreground p-3">Chaque niveau de guilde (max 20) débloque des bonus pour tous les membres.</p>
            </div>
        </div>

        <h2>V. Faire Progresser la Guilde — Paliers, Jalons et XP</h2>
        <p>
            L'expérience de guilde vient exclusivement des <strong>missions hebdomadaires</strong> et des raids. Chaque guilde sélectionne un <strong>palier d'activité (1 à 5)</strong> qui fixe les seuils des <strong>4 jalons</strong> de la jauge commune. Le cycle se réinitialise <strong>chaque mardi à 7h</strong>. Le niveau maximal (<strong>20</strong>) demande <strong>1 890 XP cumulée</strong>, avec un plafond strict de <strong>100 XP par semaine</strong>.
        </p>

        <div class="my-4 rounded-xl overflow-hidden border border-border">
            <img src="/images/guides/guilde/guild_palier.png" alt="Choix du palier d'activité de guilde" class="w-full object-cover max-h-48" />
        </div>

        <h3>Tableau complet des 5 paliers × 4 jalons</h3>
        <table>
            <thead>
                <tr>
                    <th>Palier</th>
                    <th>Actifs conseillés</th>
                    <th>Jalon 1</th>
                    <th>Jalon 2</th>
                    <th>Jalon 3</th>
                    <th>Jalon 4 (max)</th>
                    <th>XP Jalon 1 (+4/jalon)</th>
                    <th>Reconnaissances J1 (+1/jalon)</th>
                    <th>Coût reroll mission</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Palier 1</strong></td>
                    <td>~10</td>
                    <td><strong>5 000</strong></td>
                    <td>10 000</td>
                    <td>16 000</td>
                    <td>25 000</td>
                    <td>40 XP</td>
                    <td>10 (+1/jalon)</td>
                    <td>50 k.g.</td>
                </tr>
                <tr>
                    <td><strong>Palier 2</strong></td>
                    <td>~30</td>
                    <td><strong>25 000</strong></td>
                    <td>38 000</td>
                    <td>54 000</td>
                    <td>75 000</td>
                    <td>52 XP</td>
                    <td>13 (+1/jalon)</td>
                    <td>150 k.g.</td>
                </tr>
                <tr>
                    <td><strong>Palier 3</strong></td>
                    <td>~50</td>
                    <td><strong>75 000</strong></td>
                    <td>95 000</td>
                    <td>120 000</td>
                    <td>150 000</td>
                    <td>64 XP</td>
                    <td>16 (+1/jalon)</td>
                    <td>250 k.g.</td>
                </tr>
                <tr>
                    <td><strong>Palier 4</strong></td>
                    <td>~100</td>
                    <td><strong>150 000</strong></td>
                    <td>190 000</td>
                    <td>235 000</td>
                    <td>300 000</td>
                    <td>76 XP</td>
                    <td>19 (+1/jalon)</td>
                    <td>500 k.g.</td>
                </tr>
                <tr>
                    <td><strong>Palier 5</strong></td>
                    <td>~150</td>
                    <td><strong>300 000</strong></td>
                    <td>360 000</td>
                    <td>425 000</td>
                    <td>500 000</td>
                    <td>88 XP</td>
                    <td>22 (+1/jalon)</td>
                    <td>750 k.g.</td>
                </tr>
            </tbody>
        </table>

        <div class="callout callout-warning">
            <strong>Le premier jalon est le plus rentable (≈ 80 % des gains)</strong>
            <p>Les jalons 2, 3 et 4 n'ajoutent chacun que <strong>+4 XP de guilde</strong> et <strong>+1 Reconnaissance</strong>. L'objectif prioritaire chaque semaine consiste donc à sécuriser le <strong>Jalon 1</strong> sans épuiser les membres sur un palier surdimensionné. Pour passer de 1 à 20 avec le Jalon 4 du palier 5 (100 XP/sem.), comptez environ <strong>19 semaines</strong> ; avec un rythme moyen en palier 2–3, plutôt 7 à 9 mois.</p>
        </div>

        <div class="callout callout-important">
            <strong>Reconnaissances de guilde : à réclamer avant le reset du mardi !</strong>
            <p>Pour toucher les Reconnaissances d'un jalon atteint, chaque joueur doit avoir validé <strong>au moins une mission</strong> durant la semaine. Surtout, les récompenses doivent être <strong>réclamées manuellement dans le coffre de l'onglet Missions avant le mardi 7h</strong> : toute Reconnaissance non retirée est définitivement perdue au changement de cycle.</p>
        </div>

        <h2>VI. Les Missions de Guilde</h2>

        <div class="my-4 rounded-xl overflow-hidden border border-border">
            <img src="/images/guides/guilde/guild_missions.png" alt="Interface de sélection des missions" class="w-full object-cover max-h-56" />
        </div>

        <div class="callout callout-info">
            <strong>Délai de participation</strong>
            <p>Vous devez être dans la guilde depuis <strong>au moins 24 heures</strong> pour participer aux missions.</p>
        </div>

        <p>12 missions classiques par semaine, réparties entre plusieurs catégories : <strong>Donjon</strong>, <strong>Régulation</strong>, <strong>Anomalie</strong>, <strong>Songes Infinis</strong>, <strong>Contrats de guilde</strong> et <strong>Spéciales</strong>. Vous choisissez le rang et les catégories que votre guilde préfère.</p>
        <ul>
            <li>Un personnage <strong>ne peut pas valider deux fois la même mission</strong>.</li>
            <li>Marquez une mission avec l'icône étoile pour signaler votre intérêt.</li>
            <li>Changement de palier effectif <strong>la semaine suivante</strong> uniquement.</li>
        </ul>

        <h2>VII. Guildatons et Kamas de Guilde</h2>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-6">
            <div class="p-5 rounded-xl bg-surface border border-amber-500/20">
                <strong class="text-amber-300 text-sm block mb-2">🪙 Guildatons</strong>
                <p class="text-xs text-muted-foreground">Gagnés en réalisant des missions. Échangeables contre des récompenses cosmétiques (ornements, titres, décoration du hall…) auprès de l'Amateur de Guildaton dans le hall.</p>
            </div>
            <div class="p-5 rounded-xl bg-surface border border-purple-500/20">
                <strong class="text-purple-300 text-sm block mb-2">💰 Kamas de Guilde</strong>
                <p class="text-xs text-muted-foreground">Don : tranches de <strong>10 000 kamas</strong>, max 50 000/semaine/compte (après 24h de membership). 10 000 kamas = 10 kamas de guilde. Servent à changer des missions, acheter des bonus et des raids.</p>
            </div>
        </div>

        <h2>VIII. Les Raids de Guilde (MàJ 3.6)</h2>
        <p>Les raids s'achètent dans la boutique de guilde avec des <strong>kamas de guilde</strong>. Pas besoin d'appartenir à la guilde organisatrice pour y participer.</p>

        <table>
            <thead>
                <tr>
                    <th>Raid</th>
                    <th>Joueurs</th>
                    <th>Durée</th>
                    <th>Coût</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong><a href="/guides/raid-sanctuaire-jardins-eternels-dofus-guide">Sanctuaire des Jardins éternels</a></strong></td>
                    <td>8 à 16</td>
                    <td>~2 heures</td>
                    <td>480 k.g.</td>
                </tr>
                <tr>
                    <td><strong><a href="/guides/raid-gigalodon-dofus-guide">Gouffre du Gigalodon</a></strong></td>
                    <td>8 à 12</td>
                    <td>~1 heure</td>
                    <td>360 k.g.</td>
                </tr>
            </tbody>
        </table>

        <div class="callout callout-info">
            <strong>Récompenses de Raid</strong>
            <p>Dépendent du score obtenu : ressources, XP et Guildatons. Vous pouvez aider vos alliés sur plusieurs sorties, mais les récompenses sont plafonnées à <strong>une seule frise de raid par semaine</strong> (choisissez entre les deux). Le meilleur score de la guilde est retenu pour le ladder hebdomadaire (reset mardi matin).</p>
        </div>

        <h2>IX. Organisation humaine : faire durer sa guilde</h2>
        <h3>Déléguer proprement sans s'épuiser</h3>
        <p>Un meneur qui gère seul le recrutement, les missions, les raids et les conflits finit par brûler. Confiez des rôles précis à vos officiers : un responsable <strong>recrutement et accueil</strong>, un responsable <strong>missions / caisse de kamas de guilde</strong>, et un ou deux <strong>leads de sorties / raids</strong>. Structurez vos salons et vos permissions avec notre <a href="/guides/gerer-discord-guilde-dofus">guide Discord de guilde Dofus</a>.</p>
        <h3>Fixer des règles courtes et lisibles</h3>
        <p>Un bon règlement tient en 5 lignes : respect et anti-toxicité, règles claires de partage du coffre et des butins, politique sur les absences prolongées, transparence sur les rerolls de missions et sécurité anti-phishing (jamais de lien externe suspect ni de QR code Discord). Pour le détail des nouveaux outils communautaires et de l'autopilote Zaaps de la MàJ 3.8, adaptez vos habitudes de sortie aux fonctionnalités natives du jeu.</p>

        <h2>Conseils d'Organisation</h2>

        <div class="callout callout-tip">
            <strong>Rythme hebdomadaire</strong>
            <p>La semaine se réinitialise le <strong>mardi à 7h</strong>. Répartissez les 12 missions dès le début du cycle, puis envoyez un rappel le dimanche soir ou lundi pour que chaque participant pense à <strong>réclamer ses Reconnaissances</strong> avant le reset.</p>
        </div>

        <div class="callout callout-info">
            <strong>Coordonner les membres</strong>
            <p>Un personnage ne peut pas valider deux fois la même mission. SigilOS centralise ce suivi depuis le tableau de bord — assignez chaque mission à un groupe pour éviter les doublons et sécuriser le Jalon 1 sans surcharge.</p>
        </div>

        <div class="callout callout-warning">
            <strong>Bien choisir son palier</strong>
            <p>Un palier trop ambitieux crée de la pression inutile et gaspille vos kamas de guilde sur les changements de mission. Privilégiez un palier où vous atteignez systématiquement le <strong>Jalon 1</strong> — c'est là que se concentrent les récompenses.</p>
        </div>
    `,
} as const;