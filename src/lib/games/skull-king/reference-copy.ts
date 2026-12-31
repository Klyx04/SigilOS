/**
 * Skull King — aide et référence consultable du Roi des Crânes.
 * Source unique du contenu affiché par `SkullKingReference` et vérifié par les
 * tests : règles, hiérarchie, barèmes, pouvoirs, cartes, chronos et options de
 * salon. Aucune I/O ; aligné sur le moteur (`scoring.ts`, `reducer.ts`,
 * `catalog.ts`, `resolve-trick.ts`) et sur `lobby-copy.ts`.
 */

import { suitNameFr } from "./catalog";
import {
    SKULL_KING_CANNONBALL_NOTE,
    SKULL_KING_OPTION_COPY,
    SKULL_KING_SCORING_COPY,
    SKULL_KING_TEMPO_HINT,
    SKULL_KING_TIMER_BASE_SECONDS,
    describeSkullKingTempo,
} from "./lobby-copy";
import {
    SKULL_KING_PRESETS,
    SKULL_KING_TEMPO_LABELS,
    type SkullKingTempo,
} from "./protocol";

export interface SkullKingReferenceRow {
    label: string;
    text: string;
}

export type SkullKingReferenceBlock =
    | { kind: "paragraph"; text: string }
    | { kind: "list"; items: readonly string[] }
    | { kind: "rows"; rows: readonly SkullKingReferenceRow[] }
    | { kind: "note"; text: string };

export interface SkullKingReferenceSection {
    id: string;
    title: string;
    lead: string;
    blocks: readonly SkullKingReferenceBlock[];
}

export interface SkullKingReferenceDoc {
    id: string;
    kicker: string;
    title: string;
    lead: string;
    sections: readonly SkullKingReferenceSection[];
}

const row = (label: string, text: string): SkullKingReferenceRow => ({ label, text });

const rowsBlock = (...rows: SkullKingReferenceRow[]): SkullKingReferenceBlock => ({
    kind: "rows",
    rows,
});

const listBlock = (...items: string[]): SkullKingReferenceBlock => ({
    kind: "list",
    items,
});

const paragraphBlock = (text: string): SkullKingReferenceBlock => ({
    kind: "paragraph",
    text,
});

const noteBlock = (text: string): SkullKingReferenceBlock => ({ kind: "note", text });

const SUIT_NAMES = `${suitNameFr("G")}, ${suitNameFr("Y")} et ${suitNameFr("B")}`;
const TEMPO_ORDER: readonly SkullKingTempo[] = ["tranquille", "normal", "rapide"];
const TIMER = SKULL_KING_TIMER_BASE_SECONDS;

const PRESET_ROWS: SkullKingReferenceRow[] = SKULL_KING_PRESETS.map((preset) =>
    row(`Preset ${preset.label} — ${preset.cards}`, preset.description),
);

const OPTION_ROWS: SkullKingReferenceRow[] = [
    row(
        SKULL_KING_OPTION_COPY.includeAdvanced.label,
        `${SKULL_KING_OPTION_COPY.includeAdvanced.help} (${SKULL_KING_OPTION_COPY.includeAdvanced.onLabel} / ${SKULL_KING_OPTION_COPY.includeAdvanced.offLabel}).`,
    ),
    row(
        SKULL_KING_OPTION_COPY.includeExtension.label,
        `${SKULL_KING_OPTION_COPY.includeExtension.help} (${SKULL_KING_OPTION_COPY.includeExtension.onLabel} / ${SKULL_KING_OPTION_COPY.includeExtension.offLabel}).`,
    ),
    row(
        SKULL_KING_OPTION_COPY.piratePowers.label,
        `${SKULL_KING_OPTION_COPY.piratePowers.help} (${SKULL_KING_OPTION_COPY.piratePowers.onLabel} / ${SKULL_KING_OPTION_COPY.piratePowers.offLabel}).`,
    ),
    row(
        SKULL_KING_OPTION_COPY.cannonball.label,
        `${SKULL_KING_OPTION_COPY.cannonball.help} (${SKULL_KING_OPTION_COPY.cannonball.onLabel} / ${SKULL_KING_OPTION_COPY.cannonball.offLabel}).`,
    ),
];

const TEMPO_ROWS: SkullKingReferenceRow[] = TEMPO_ORDER.map((tempo) =>
    row(`Rythme ${SKULL_KING_TEMPO_LABELS[tempo]}`, describeSkullKingTempo(tempo)),
);

export const SKULL_KING_REFERENCE: SkullKingReferenceDoc = {
    id: "skull-king-reference",
    kicker: "Le Roi des Crânes · Skull King × SigilOS",
    title: "Aide & référence",
    lead: "Toutes les règles du Roi des Crânes : déroulement, hiérarchie des cartes, barèmes, pouvoirs, cartes spéciales, chronos et options de salon.",
    sections: [
        {
            id: "deroulement",
            title: "But du jeu et déroulement",
            lead: "De 2 à 9 joueurs, 10 manches : mise le nombre exact de plis que tu vas remporter, puis honore ton contrat.",
            blocks: [
                paragraphBlock(
                    "Une partie dure 10 manches. À la manche r, chaque main reçoit r cartes (de 1 à 10), plafonné par ce que permet la pioche : floor(taille de la pioche / nombre de mains). À 8 joueurs, les manches 9 et 10 se jouent avec 8 cartes par joueur (règle officielle). Le reste du paquet forme la pioche non distribuée, face cachée ; tout est mélangé avant chaque manche. À 2 joueurs, le fantôme de Barbe-Grise tient une troisième main et le Butin, les 0/14, le 15 joker et La Planche sont retirés.",
                ),
                rowsBlock(
                    row(
                        "1. Mise simultanée",
                        "Chaque joueur choisit en secret un nombre de plis de 0 à cartes distribuées ; les mises sont révélées ensemble. La mise est un contrat exact, ni en dessous ni au-dessus (sauf pouvoir du Colosse ou effet de carte).",
                    ),
                    row(
                        "2. Pli",
                        "L'entameur pose une carte, puis on joue dans le sens horaire. Le gagnant ramasse le pli et entame le suivant.",
                    ),
                    row(
                        "3. Couleur demandée",
                        "Une carte numérotée en entame fixe la couleur demandée. Si tu as une carte numérotée de cette couleur, tu dois en jouer une ; toute carte spéciale reste toujours jouable. Sinon, joue ce que tu veux. L'atout est le Pavillon du Roi (noir).",
                    ),
                    row(
                        "4. Entame spéciale",
                        "Pirate, Sirène, Roi des Crânes, Panthère-Pirate ou Créature marine en entame : aucune couleur à suivre. Fuite, Panthère-Fuite, Butin, La Planche, Le Casier de Davy Jones et La Dernière Salve défèrent la couleur au joueur suivant : la première carte numérotée posée la fixe ; un personnage ou une créature verrouille alors le pli sans couleur.",
                    ),
                    row(
                        "5. Décompte",
                        "Quand toutes les cartes de la manche sont jouées, chacun marque ses points (voir les barèmes). La manche suivante distribue une carte de plus ; après la manche 10, le plus grand total gagne. En cas d'égalité au sommet, des manches de départage sont jouées (même distribution que la manche 10) jusqu'à départager ; au-delà de 5 manches supplémentaires, la victoire reste partagée. Les totaux négatifs sont autorisés.",
                    ),
                ),
                noteBlock(
                    "À 2 joueurs, la Panthère des Brumes du fantôme est toujours déclarée Fuite.",
                ),
            ],
        },
        {
            id: "hierarchie",
            title: "Hiérarchie des cartes",
            lead: "Du plus faible au plus fort en jeu normal, hors effets spéciaux des Créatures marines. Les égalités se tranchent par la première carte jouée.",
            blocks: [
                rowsBlock(
                    row(
                        "Niveau 0 — Fuites",
                        "Fuite, Esquive, Recul, Brume, Dérobade, Panthère déclarée Fuite et Butin joué comme une Fuite perdent contre toute autre carte. Si toutes les cartes du pli sont des Fuites, la première jouée gagne.",
                    ),
                    row(
                        "Niveau 1 — numérotées hors couleur",
                        "Une carte numérotée d'une autre couleur que la couleur demandée perd, même si sa valeur est plus haute.",
                    ),
                    row(
                        "Niveau 2 — couleur demandée",
                        "Les cartes numérotées de la couleur demandée ; la plus haute valeur gagne, égalité = première jouée.",
                    ),
                    row(
                        "Niveau 3 — atout",
                        "Pavillon du Roi (noir) 1 à 14 : bat toutes les couleurs standards ; entre deux noires, la plus haute gagne.",
                    ),
                    row(
                        "Niveau 4 — personnages",
                        "Pirate > Sirène > Roi des Crânes > atout (Pavillon du Roi) > couleur demandée > autres. Le cycle est complet : Pirate bat Sirène, Sirène bat Roi des Crânes, Roi des Crânes bat Pirate.",
                    ),
                ),
                listBlock(
                    "Pirate (La Marmitaine, Le Contrebandier, Le Parieur, L'Oracle, Le Colosse, La Tisseuse) : bat les numérotées, l'atout et les Sirènes ; entre Pirates, le premier joué gagne. Battu par le Roi des Crânes et le Second du Roi.",
                    "Sirène (L'Ondine, La Nixe) : bat les numérotées, le Second du Roi et le Roi des Crânes ; perd contre les Pirates ; entre Sirènes, la première jouée gagne.",
                    "Roi des Crânes : bat les numérotées, tous les Pirates et le Second du Roi ; seule la Sirène le bat.",
                    "Second du Roi : bat tous les Pirates ; perd contre les Sirènes et le Roi des Crânes.",
                    "Cycle à trois : si un Pirate, une Sirène et le Roi des Crânes sont dans le même pli, la Sirène gagne toujours ; seul le bonus « Sirène capture Roi des Crânes » (+40) est marqué.",
                ),
                rowsBlock(
                    row(
                        "La Panthère des Brumes (Tigresse)",
                        "Déclare Pirate ou Fuite à la pose et prend toutes les caractéristiques du rôle choisi (y compris le bonus de capture du Roi des Crânes : +30 si déclarée Pirate, rien si Fuite).",
                    ),
                    row(
                        "0/14 de l'Almanax",
                        "Déclare 0 ou 14 à la pose, sans bonus de 14. Déclaré 0, il compte comme une carte numérotée de valeur 0 : il bat les Fuites mais perd contre une carte numérotée de valeur supérieure dans la même catégorie de couleur, et contre les spéciales ; déclaré 14, il suit la force d'un 14 de sa couleur. Égalité : première jouée, l'atout tranche entre couleurs.",
                    ),
                    row(
                        "15 joker des Songes",
                        "Valeur 15 et couleur joker parmi Plume d'Émeraude, Coffre de Kamas ou Carte des Songes, jamais le Pavillon du Roi. S'il n'y a pas encore de couleur demandée, il en fixe une parmi les trois couleurs standards ; si une couleur standard est demandée, il compte comme cette couleur avec la valeur 15 et bat le 14 ; si le Pavillon du Roi est demandé, il reste hors atout et perd contre celui-ci. Carte spéciale, il reste toujours jouable.",
                    ),
                ),
                noteBlock(
                    "La Panthère des Brumes, le 15 joker en entame et les 0/14 exigent une déclaration à la pose.",
                ),
            ],
        },
        {
            id: "scores",
            title: "Barèmes de score et bonus",
            lead: "Deux modes : Classique (défaut) et Rascal. Sauf mention contraire, les bonus ne comptent que si la mise est réussie.",
            blocks: [
                noteBlock(`Classique : ${SKULL_KING_SCORING_COPY.classic.help}`),
                noteBlock(`Rascal : ${SKULL_KING_SCORING_COPY.rascal.help}`),
                rowsBlock(
                    row(
                        "Classique — mise ≥ 1 réussie",
                        "+20 points par pli annoncé (exemple : mise 3 réussie = +60).",
                    ),
                    row(
                        "Classique — mise ≥ 1 ratée",
                        "−10 points par pli d'écart (aucun point pour les plis remportés).",
                    ),
                    row(
                        "Classique — mise 0 réussie",
                        "+10 points par carte distribuée.",
                    ),
                    row(
                        "Classique — mise 0 ratée",
                        "−10 points par carte distribuée.",
                    ),
                    row(
                        "Rascal — mise exacte (Direct Hit)",
                        "10 points par carte distribuée (10 × cartes) + 100 % des bonus.",
                    ),
                    row(
                        "Rascal — 1 pli d'écart (Glancing Blow)",
                        "5 points par carte distribuée (moitié de 10 × cartes) + 50 % des bonus, chaque ligne arrondie avec Math.round.",
                    ),
                    row(
                        "Rascal — 2 plis d'écart ou plus (Complete Miss)",
                        "0 point de base et 0 bonus ; le barème Rascal n'inflige pas de malus de base.",
                    ),
                    row(
                        "Cannonball (option Rascal)",
                        "Choix simultané après révélation des mises, à la place de Grapeshot : 15 points par carte distribuée si la mise est exacte, 0 sinon (même à 1 pli d'écart) ; bonus uniquement si la mise est exacte.",
                    ),
                    row(
                        "Grapeshot",
                        "Barème Rascal standard : 10 points par carte distribuée, moitié à 1 pli d'écart, 0 au-delà.",
                    ),
                    row(
                        "Pari du Parieur (pouvoir)",
                        "0, 10 ou 20 points pariés : +10 ou +20 si la mise de manche est exacte, −10 ou −20 sinon (même à 1 pli d'écart).",
                    ),
                ),
                rowsBlock(
                    row(
                        "14 standard capturé",
                        "+10 par 14 (Plume d'Émeraude, Coffre de Kamas ou Carte des Songes), dans un pli gagné par le joueur.",
                    ),
                    row(
                        "14 Pavillon du Roi capturé",
                        "+20, dans un pli gagné par le joueur.",
                    ),
                    row(
                        "8 de saison capturé",
                        "+5 par 8 supplémentaire capturé.",
                    ),
                    row(
                        "7 de saison capturé",
                        "−5 par 7 supplémentaire capturé.",
                    ),
                    row(
                        "Sirène capturée par un Pirate",
                        "+20 par Sirène.",
                    ),
                    row(
                        "Pirate capturé par le Roi des Crânes",
                        "+30 par Pirate (y compris Panthère déclarée Pirate).",
                    ),
                    row(
                        "Roi des Crânes capturé par une Sirène",
                        "+40 (une seule fois par pli).",
                    ),
                    row(
                        "Second du Roi capturé par le Roi des Crânes ou une Sirène",
                        "+30 ; le Second du Roi ne rapporte aucun bonus pour avoir capturé des Pirates.",
                    ),
                    row(
                        "Alliance du Butin de guilde",
                        "+20 au joueur du Butin et +20 au gagnant du pli, uniquement si leurs DEUX mises sont exactes (jamais de demi-alliance, même au Rascal). Deux Butins dans un pli = deux alliances distinctes. Butin entamé suivi uniquement de Fuites : aucune alliance.",
                    ),
                    row(
                        "Casier de Davy Jones",
                        "+20 par Créature marine détruite (Le Kraken des Abysses, La Baleine blanche, La Raie des Abysses), quel que soit l'ordre.",
                    ),
                ),
                noteBlock(
                    "Au Classique, une mise ratée fait perdre tous les bonus (y compris les 7/8 et le Butin). Au Rascal, les bonus suivent le multiplicateur (100 %, 50 % ou 0) ligne par ligne avec Math.round (exemple : −5 à moitié = −2) ; le Butin reste soumis à la double mise exacte. Les cartes détruites ou non capturées ne rapportent rien.",
                ),
            ],
        },
        {
            id: "pouvoirs",
            title: "Pouvoirs des pirates",
            lead: "Option de salon « Pouvoirs des 5 pirates » : chaque pirate de base débloque son pouvoir quand il remporte lui-même le pli. La Tisseuse et le Second du Roi ont leur propre pouvoir dès que les cartes légendaires sont activées.",
            blocks: [
                rowsBlock(
                    row(
                        "La Marmitaine (rosie)",
                        "Désigner n'importe quel joueur, soi inclus, pour entamer le pli suivant.",
                    ),
                    row(
                        "Le Contrebandier (bendt)",
                        "Piocher 2 cartes dans la pioche non distribuée puis défausser 2 cartes face cachée (les cartes piochées peuvent être défaussées ; la main garde sa taille). Nécessite au moins 2 cartes dans la pioche non distribuée.",
                    ),
                    row(
                        "Le Parieur (rascal)",
                        "Parie 0, 10 ou 20 points : le pari est gagné si sa mise de manche est exacte, perdu sinon (même à 1 pli d'écart).",
                    ),
                    row(
                        "L'Oracle (juanita)",
                        "Regarder en privé les cartes de la pioche non distribuée de la manche, pour savoir ce qui n'est pas en jeu.",
                    ),
                    row(
                        "Le Colosse (harry)",
                        "Ajuster sa mise de ±1 (ou ne rien changer), dans la limite de 0 à cartes distribuées. Seul pouvoir utilisable après le dernier pli d'une manche.",
                    ),
                    row(
                        "La Tisseuse (Mary Thorne, mary)",
                        "Pirate des cartes légendaires. Choisir un joueur : une carte au hasard de sa main devra être jouée au pli suivant, quelles que soient la couleur demandée et les autres effets.",
                    ),
                    row(
                        "Le Second du Roi (firstMate)",
                        "Quand il remporte un pli, son joueur peut copier les pouvoirs des Pirates capturés dans ce pli, un par un et dans l'ordre de son choix (La Panthère n'a pas de pouvoir ; les options de pouvoirs doivent être actives). Il ne gagne aucun bonus pour avoir capturé des Pirates.",
                    ),
                ),
                noteBlock(
                    "Les pouvoirs sont optionnels et se déclenchent immédiatement après le pli gagné, uniquement si tu as joué le pirate vainqueur (pas si tu l'as capturé). Sauf Le Colosse, ils ne sont pas proposés au dernier pli de la manche. Le Second du Roi ne copie que les pouvoirs utilisables à ce moment-là.",
                ),
            ],
        },
        {
            id: "cartes",
            title: "Cartes spéciales, avancées et légendaires",
            lead: "70 cartes de base (dont 5 pirates, 2 Sirènes, le Roi des Crânes, la Panthère, 5 Fuites et 56 numérotées), 4 cartes avancées (74 au total) et 19 cartes légendaires (93 au total).",
            blocks: [
                paragraphBlock(
                    `Couleurs : ${SUIT_NAMES} sont les trois couleurs standards ; ${suitNameFr("K")} (noir) est l'atout. Chaque couleur standard compte 1 à 14 en base, le Pavillon du Roi également.`,
                ),
                paragraphBlock(
                    "Les cartes avancées et les cartes légendaires se combinent librement : 70 cartes (base), 74 (base + avancées), 89 (base + légendaires) ou 93 (les deux). 9 joueurs exigent les 93 cartes.",
                ),
                rowsBlock(
                    row(
                        "Fuites — Fuite, Esquive, Recul, Brume, Dérobade",
                        "Perdent contre toute autre carte ; si seules des Fuites (ou Panthère-Fuite / Butin) sont dans le pli, la première jouée gagne. Toujours jouables.",
                    ),
                    row(
                        "La Panthère des Brumes (Tigresse)",
                        "Déclare Pirate ou Fuite à la pose.",
                    ),
                    row(
                        "Pirates de base — La Marmitaine, Le Contrebandier, Le Parieur, L'Oracle, Le Colosse",
                        "Battent les numérotées, l'atout et les Sirènes ; le premier Pirate joué gagne entre Pirates ; +20 par Sirène capturée.",
                    ),
                    row(
                        "Le Roi des Crânes",
                        "Bat les numérotées, tous les Pirates et le Second du Roi ; seule la Sirène le bat ; +30 par Pirate capturé et +30 pour le Second du Roi capturé.",
                    ),
                    row(
                        "Sirènes — L'Ondine, La Nixe",
                        "Battent les numérotées, le Second du Roi et le Roi des Crânes ; perdent contre les Pirates ; +40 en capturant le Roi des Crânes, +30 en capturant le Second du Roi.",
                    ),
                ),
                rowsBlock(
                    row(
                        "Cartes avancées (option, 74 cartes)",
                        "Ajoutent Le Kraken des Abysses, La Baleine blanche et 2 Butins de guilde.",
                    ),
                    row(
                        "Le Kraken des Abysses",
                        "Détruit le pli entier : personne ne gagne, aucune carte n'est capturée. Le joueur qui aurait gagné sans les Créatures marines entame le suivant (si Kraken et Baleine sont joués, on retire les deux pour ce calcul). En entame, aucune couleur à suivre ; joué après une couleur établie, les joueurs suivants suivent toujours cette couleur.",
                    ),
                    row(
                        "La Baleine blanche",
                        "Neutralise les cartes spéciales du pli (elles ne gagnent pas et ne rapportent rien) ; seules les numérotées comptent et la plus haute valeur gagne, égalité = première jouée. Si aucune numérotée n'est jouée, le pli est écarté et le joueur qui aurait gagné sans la Baleine entame le suivant. En entame, aucune couleur ; jouée après une couleur établie, on continue de la suivre. Si Kraken et Baleine sont dans le pli, la seconde jouée l'emporte : la première agit comme une Fuite ; Baleine seconde = règle Baleine, Kraken second = pli détruit et entameur = gagnant sans les deux.",
                    ),
                    row(
                        "Butin de guilde",
                        "Se joue comme une Fuite. Forme une alliance entre son joueur et le gagnant du pli : +20 à chacun si leurs deux mises sont exactes. Si le Butin est entamé et que tous les autres jouent des Fuites, le joueur du Butin gagne le pli mais aucune alliance n'est créée. Deux Butins = deux alliances distinctes.",
                    ),
                ),
                rowsBlock(
                    row(
                        "Cartes légendaires (option, 93 cartes)",
                        "Ajoutent 19 cartes : 4 sept et 4 huit de saison, 4 cartes 0/14 de l'Almanax (une par couleur), le 15 joker des Songes, La Tisseuse, Le Second du Roi, La Raie des Abysses, La Planche, Le Casier de Davy Jones et La Dernière Salve.",
                    ),
                    row(
                        "7 et 8 de saison",
                        "Numérotées normales en 4 exemplaires par rang (égalité = première jouée). Capturer un 8 de saison : +5 chacun ; capturer un 7 de saison : −5 chacun.",
                    ),
                    row(
                        "0/14 de l'Almanax",
                        "Une carte par couleur ; déclarer 0 ou 14 à la pose, jamais de bonus de 14. Retirées à 2 joueurs.",
                    ),
                    row(
                        "15 joker des Songes",
                        "Valeur 15 et couleur joker parmi les trois couleurs standards, jamais le Pavillon du Roi ; en entame, fixe la couleur demandée choisie ; sur couleur standard demandée, compte comme cette couleur et bat le 14 ; sur Pavillon du Roi demandé, perd contre l'atout. Carte spéciale toujours jouable. Retiré à 2 joueurs.",
                    ),
                    row(
                        "La Tisseuse (Mary Thorne)",
                        "Pirate : perd contre le Roi des Crânes et le Second du Roi, bat les Sirènes. Quand elle gagne un pli, force une carte au hasard de la main d'un joueur à être jouée au pli suivant.",
                    ),
                    row(
                        "Le Second du Roi",
                        "Bat tous les Pirates ; perd contre les Sirènes et le Roi des Crânes. Quand il gagne un pli, copie les pouvoirs des Pirates capturés ; aucun bonus pour les Pirates qu'il capture ; s'il est capturé par le Roi des Crânes ou une Sirène, ceux-ci gagnent +30.",
                    ),
                    row(
                        "La Raie des Abysses (Raie tachetée)",
                        "Comme la Baleine blanche, mais la plus petite valeur numérique gagne (égalité = première jouée) ; les spéciales et personnages ne peuvent pas gagner et sont neutralisés. En entame, aucune couleur ; en cours de pli, la couleur établie se suit. Si aucune numérotée, le pli est écarté et le joueur qui aurait gagné sans la Raie entame le suivant.",
                    ),
                    row(
                        "La Planche (Supplice de la planche)",
                        "Ne gagne jamais. Quand elle est jouée, son joueur retire un Pirate standard présent dans le pli (les 5 pirates de base ou La Tisseuse ; ni La Panthère ni Le Second). En entame, la couleur est déférée au joueur suivant ; ce n'est pas une Fuite. Si le Roi des Crânes gagne un pli où un Pirate a été retiré, pas de bonus pour ce Pirate. Retirée à 2 joueurs.",
                    ),
                    row(
                        "Le Casier de Davy Jones",
                        "Ne gagne jamais. Détruit toutes les Créatures marines du pli (Le Kraken des Abysses, La Baleine blanche, La Raie des Abysses) quel que soit l'ordre et neutralise leurs effets ; Davy Jones et les Créatures sont retirés, puis la plus haute carte restante gagne selon l'ordre du pli. S'il ne reste aucune carte gagnante, l'entameur initial du pli relance. +20 par Créature marine détruite par Davy Jones. En entame, la couleur est déférée au joueur suivant.",
                    ),
                    row(
                        "La Dernière Salve",
                        "Ne gagne jamais. Quand elle est jouée, son joueur pose une carte supplémentaire après le tour normal de tous, en suivant la couleur demandée. Il saute le dernier pli de la manche, sauf s'il a joué La Dernière Salve lors de ce dernier pli ; s'il n'a plus qu'elle en main au dernier pli, aucune carte supplémentaire n'est jouée. En entame, la couleur est déférée au joueur suivant ; ce n'est pas une Fuite.",
                    ),
                ),
                noteBlock(
                    "Créatures marines : Le Kraken des Abysses, La Baleine blanche et La Raie des Abysses. Quand plusieurs sont dans un pli, la dernière jouée applique son effet ; Le Casier de Davy Jones neutralise toutes les Créatures avant cet effet.",
                ),
            ],
        },
        {
            id: "chronos",
            title: "Chronos et réserve",
            lead: "Chaque phase a un temps limité, adapté au rythme choisi par l'hôte dans le salon. Le temps restant s'affiche dans le bandeau de la table.",
            blocks: [
                rowsBlock(
                    row(
                        "Chrono de base (×1)",
                        `Mise ${TIMER.bid} s · Carte ${TIMER.card} s · Pouvoirs ${TIMER.ability} s · Scores ${TIMER.score} s.`,
                    ),
                    row(
                        "Réserve de carte",
                        `${TIMER.reserve} s par joueur et par partie (×2 / ×1 / ×0,6 selon le rythme). Elle prend le relais quand le chrono de carte est dépassé et n'est pas rechargée.`,
                    ),
                    ...TEMPO_ROWS,
                ),
                noteBlock(SKULL_KING_TEMPO_HINT),
            ],
        },
        {
            id: "salon",
            title: "Options de salon et presets",
            lead: "L'hôte choisit un preset ou règle chaque option avant de lancer la partie. Les parties de cette version sont amicales, sans classement.",
            blocks: [
                rowsBlock(
                    row(
                        "Joueurs",
                        "De 2 à 9 joueurs. À 2 joueurs, le fantôme de Barbe-Grise complète la table et le Butin, les 0/14, le 15 joker et La Planche sont retirés. 9 joueurs exigent les cartes légendaires (93 cartes).",
                    ),
                    row(
                        "Mode de score",
                        `${SKULL_KING_SCORING_COPY.classic.label} (défaut) ou ${SKULL_KING_SCORING_COPY.rascal.label} ; Cannonball / Grapeshot n'existe qu'avec Rascal.`,
                    ),
                    ...PRESET_ROWS,
                ),
                rowsBlock(...OPTION_ROWS),
                noteBlock(SKULL_KING_CANNONBALL_NOTE),
            ],
        },
        {
            id: "glossaire",
            title: "Glossaire",
            lead: "Vocabulaire utile pour lire la table et les comptes rendus.",
            blocks: [
                rowsBlock(
                    row("Pli (Trick)", "Tour où chaque joueur pose une carte."),
                    row("Manche (Round)", "Distribution de 1 à 10 cartes par joueur ; 10 manches par partie, puis manches de départage en cas d'égalité au sommet."),
                    row("Mise (Bid)", "Nombre exact de plis annoncé par un joueur."),
                    row("Entameur (Leader)", "Joueur qui pose la première carte du pli."),
                    row("Couleur demandée (Lead suit)", "Couleur fixée par la première carte numérotée du pli."),
                    row("Atout (Trump)", "Pavillon du Roi (noir), qui bat les couleurs standards."),
                    row("Fuite / Repli (Escape)", "Carte qui perd contre toute autre carte."),
                    row("Butin (Loot)", "Fuite qui forme une alliance à +20 si les deux mises sont exactes."),
                    row("Créature marine (Sea Monster)", "Le Kraken des Abysses, La Baleine blanche ou La Raie des Abysses."),
                    row("Dernière salve (The Last Volley)", "Carte supplémentaire après tous ; son joueur saute le dernier pli."),
                    row("Second (First Mate)", "Bat les Pirates et copie les pouvoirs des Pirates capturés."),
                    row("Rascal scoring", "Barème 10 par carte, tout / moitié / rien selon l'écart de mise."),
                    row("Grapeshot / Cannonball", "Rascal standard / 15 par carte si la mise est exacte."),
                    row("Pioche non distribuée (Draw pile)", "Cartes face cachée retirées de la manche, utiles à L'Oracle ou au Contrebandier."),
                    row("Réserve (Reserve)", "Temps de secours propre à chaque joueur et par partie en cas de dépassement du chrono de carte."),
                ),
            ],
        },
    ],
};
