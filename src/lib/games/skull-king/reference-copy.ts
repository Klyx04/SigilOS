/**
 * Skull King — aide et référence consultable du Chouque (Île de Moon).
 * Source unique du contenu affiché par `SkullKingReference` et vérifié par les
 * tests : règles, hiérarchie, barèmes, pouvoirs, cartes, chronos et options de
 * salon. Aucune I/O ; aligné sur le moteur (`scoring.ts`, `reducer.ts`,
 * `catalog.ts`, `resolve-trick.ts`) et sur `lobby-copy.ts`.
 */

import { suitLabelFr, type CardId } from "./catalog";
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
    /** Carte du catalogue illustrant la ligne (vignette visuelle, sans dupliquer le texte). */
    cardId?: CardId;
}

export interface SkullKingReferenceCardRef {
    id: CardId;
    caption?: string;
}

export interface SkullKingReferenceCardGroup {
    title: string;
    cards: readonly SkullKingReferenceCardRef[];
}

export interface SkullKingReferenceStat {
    label: string;
    value: string;
}

export type SkullKingReferenceBlock =
    | { kind: "paragraph"; text: string; heading?: string }
    | { kind: "list"; items: readonly string[]; heading?: string }
    | { kind: "rows"; rows: readonly SkullKingReferenceRow[]; heading?: string }
    | { kind: "note"; text: string };

export interface SkullKingReferenceSection {
    id: string;
    title: string;
    lead: string;
    blocks: readonly SkullKingReferenceBlock[];
    /** Repères chiffrés ou exemples affichés en tuiles au-dessus des blocs. */
    stats?: readonly SkullKingReferenceStat[];
    /** Vignettes de cartes regroupées par famille pour la lecture visuelle. */
    cardGroups?: readonly SkullKingReferenceCardGroup[];
}

export interface SkullKingReferenceDoc {
    id: string;
    kicker: string;
    title: string;
    lead: string;
    stats?: readonly SkullKingReferenceStat[];
    sections: readonly SkullKingReferenceSection[];
}

const row = (label: string, text: string, cardId?: CardId): SkullKingReferenceRow =>
    cardId ? { label, text, cardId } : { label, text };

const headingRows = (
    heading: string,
    ...rows: SkullKingReferenceRow[]
): SkullKingReferenceBlock => ({
    kind: "rows",
    heading,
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

const SUIT_NAMES = `${suitLabelFr("G")}, ${suitLabelFr("Y")} et ${suitLabelFr("B")}`;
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
    kicker: "Le Chouque · Skull King × SigilOS",
    title: "Aide & référence — Le Chouque",
    lead: "Toutes les règles du Chouque, sur le pont du Bateau du Chouque face à l'Île de Moon : déroulement, hiérarchie des cartes, barèmes, pouvoirs, cartes spéciales, chronos et options de salon.",
    stats: [
        { label: "Joueurs", value: "2 à 9" },
        { label: "Manches", value: "10" },
        { label: "Cartes", value: "70 à 93" },
        { label: "Atout", value: "Pavillon du Chouque" },
    ],
    sections: [
        {
            id: "deroulement",
            title: "But du jeu et déroulement",
            lead: "De 2 à 9 joueurs, 10 manches : mise le nombre exact de plis que tu vas remporter, puis honore ton contrat.",
            stats: [
                { label: "Manches", value: "10" },
                { label: "Joueurs", value: "2 à 9" },
                { label: "Distribution", value: "1 → 10 cartes" },
            ],
            blocks: [
                paragraphBlock(
                    "Une partie dure 10 manches. À la manche r, chaque main reçoit r cartes (de 1 à 10), plafonné par ce que permet la pioche : floor(taille de la pioche / nombre de mains). À 8 joueurs, les manches 9 et 10 se jouent avec 8 cartes par joueur (règle officielle). Le reste du paquet forme la pioche non distribuée, face cachée ; tout est mélangé avant chaque manche. À 2 joueurs, le fantôme de Barbe-Grise tient une troisième main et les Œufs de Kokoko, les 0/14, le 15 de Moon et la Planche du Chouque sont retirés.",
                ),
                headingRows(
                    "Les 5 étapes d'une manche",
                    row(
                        "1. Mise simultanée",
                        "Chaque joueur choisit en secret un nombre de plis de 0 à cartes distribuées ; les mises sont révélées ensemble. La mise est un contrat exact, ni en dessous ni au-dessus (sauf pouvoir de L'Égorgeur ou effet de carte).",
                    ),
                    row(
                        "2. Pli",
                        "L'entameur pose une carte, puis on joue dans le sens horaire. Le gagnant ramasse le pli et entame le suivant.",
                    ),
                    row(
                        "3. Couleur demandée",
                        "Une carte numérotée en entame fixe la couleur demandée. Si tu as une carte numérotée de cette couleur, tu dois en jouer une ; toute carte spéciale reste toujours jouable. Sinon, joue ce que tu veux. L'atout est le Noir/atout (Pavillon du Chouque).",
                    ),
                    row(
                        "4. Entame spéciale",
                        "Pirate, Sirène, Chouque, Tigrokoko-Pirate ou Créature marine en entame : aucune couleur à suivre. Fuite, Tigrokoko-Fuite, Œuf de Kokoko, La Planche du Chouque, Le Casier des Noyés et La Dernière Salve du Chouque défèrent la couleur au joueur suivant : la première carte numérotée posée la fixe ; un personnage ou une créature verrouille alors le pli sans couleur.",
                    ),
                    row(
                        "5. Décompte",
                        "Quand toutes les cartes de la manche sont jouées, chacun marque ses points (voir les barèmes). La manche suivante distribue une carte de plus ; après la manche 10, le plus grand total gagne. En cas d'égalité au sommet, des manches de départage sont jouées (même distribution que la manche 10) jusqu'à départager ; au-delà de 5 manches supplémentaires, la victoire reste partagée. Les totaux négatifs sont autorisés.",
                    ),
                ),
                noteBlock(
                    "À 2 joueurs, le Tigrokoko du fantôme est toujours déclaré Fuite.",
                ),
            ],
        },
        {
            id: "hierarchie",
            title: "Hiérarchie des cartes",
            lead: "Du plus faible au plus fort en jeu normal, hors effets spéciaux des Créatures marines. Les égalités se tranchent par la première carte jouée.",
            cardGroups: [
                {
                    title: "Niveau 0 · Fuites",
                    cards: [
                        { id: "X_ESCAPE_1", caption: "Nodkoko" },
                        { id: "X_ESCAPE_2", caption: "Grokoko Fuyard" },
                        { id: "X_ESCAPE_3", caption: "Grokoko Peureux" },
                        { id: "X_ESCAPE_4", caption: "Brume de Moon" },
                        { id: "X_ESCAPE_5", caption: "Tikoko" },
                    ],
                },
                {
                    title: "Niveaux 1 à 3 · Numérotées 1 à 14 et atout",
                    cards: [
                        { id: "G14", caption: "Feuille de Vieux Grokoko 14" },
                        { id: "Y14", caption: "Pulpe de Nodkoko 14" },
                        { id: "B14", caption: "Carte de Moon 14" },
                        { id: "K14", caption: "Pavillon du Chouque 14" },
                    ],
                },
                {
                    title: "Niveau 4 · Personnages",
                    cards: [
                        { id: "P_ROSIE", caption: "Jack Martel" },
                        { id: "X_MERMAID_1", caption: "Servante de Moon" },
                        { id: "X_SKULL_KING", caption: "Le Chouque" },
                        { id: "X_FIRST_MATE", caption: "Kaponor, Second du Chouque" },
                        { id: "X_TIGER", caption: "Tigrokoko" },
                    ],
                },
                {
                    title: "Déclarations, joker et Créatures marines",
                    cards: [
                        { id: "G00_14", caption: "0/14 du Cycle de Moon" },
                        { id: "X_WILD15", caption: "Le 15 de Moon" },
                        { id: "X_KRAKEN", caption: "La Tortue Colossale de Moon" },
                        { id: "X_WHALE", caption: "La Baleine de Moon" },
                        { id: "X_LOOT_1", caption: "Œuf de Kokoko" },
                    ],
                },
            ],
            blocks: [
                headingRows(
                    "Les 5 niveaux de force",
                    row(
                        "Niveau 0 — Fuites",
                        "Nodkoko, Grokoko Fuyard, Grokoko Peureux, Brume de Moon, Tikoko, Tigrokoko déclaré Fuite et Œuf de Kokoko joué comme une Fuite perdent contre toute autre carte. Si toutes les cartes du pli sont des Fuites, la première jouée gagne.",
                        "X_ESCAPE_1",
                    ),
                    row(
                        "Niveau 1 — numérotées hors couleur",
                        "Une carte numérotée d'une autre couleur que la couleur demandée perd, même si sa valeur est plus haute.",
                        "B14",
                    ),
                    row(
                        "Niveau 2 — couleur demandée",
                        "Les cartes numérotées de la couleur demandée ; la plus haute valeur gagne, égalité = première jouée.",
                        "G14",
                    ),
                    row(
                        "Niveau 3 — atout",
                        "Noir/atout (Pavillon du Chouque) 1 à 14 : bat toutes les couleurs standards ; entre deux noires, la plus haute gagne.",
                        "K14",
                    ),
                    row(
                        "Niveau 4 — personnages",
                        "Pirate > Sirène > Chouque > atout (Pavillon du Chouque) > couleur demandée > autres. Le cycle est complet : Pirate bat Sirène, Sirène bat le Chouque, le Chouque bat Pirate.",
                        "X_SKULL_KING",
                    ),
                ),
                listBlock(
                    "Pirate (Jack Martel, Pilpoil, Gros Bob, Nomoon, L'Égorgeur, Mamie Voudou) : bat les numérotées, l'atout et les Sirènes ; entre Pirates, le premier joué gagne. Battu par le Chouque et Kaponor (Second du Chouque).",
                    "Sirène (Servante de Moon, Moon) : bat les numérotées, Kaponor et le Chouque ; perd contre les Pirates ; entre Sirènes, la première jouée gagne.",
                    "Chouque : bat les numérotées, tous les Pirates et Kaponor (Second du Chouque) ; seule la Sirène le bat.",
                    "Second du Chouque (Kaponor) : bat tous les Pirates ; perd contre les Sirènes et le Chouque.",
                    "Cycle à trois : si un Pirate, une Sirène et le Chouque sont dans le même pli, la Sirène gagne toujours ; seul le bonus « Sirène capture Chouque » (+40) est marqué.",
                ),
                headingRows(
                    "Cas particuliers : déclarations et joker",
                    row(
                        "Tigrokoko (Tigresse)",
                        "Déclare Pirate ou Fuite à la pose et prend toutes les caractéristiques du rôle choisi (y compris le bonus de capture du Chouque : +30 si déclarée Pirate, rien si Fuite).",
                        "X_TIGER",
                    ),
                    row(
                        "0/14 du Cycle de Moon",
                        "Déclare 0 ou 14 à la pose, sans bonus de 14. Déclaré 0, il compte comme une carte numérotée de valeur 0 : il bat les Fuites mais perd contre une carte numérotée de valeur supérieure dans la même catégorie de couleur, et contre les spéciales ; déclaré 14, il suit la force d'un 14 de sa couleur. Égalité : première jouée, l'atout tranche entre couleurs.",
                        "G00_14",
                    ),
                    row(
                        "Le 15 de Moon",
                        `Valeur 15 et couleur joker parmi ${suitLabelFr("G")}, ${suitLabelFr("Y")} ou ${suitLabelFr("B")}, jamais le Pavillon du Chouque. S'il n'y a pas encore de couleur demandée, il en fixe une parmi les trois couleurs standards ; si une couleur standard est demandée, il compte comme cette couleur avec la valeur 15 et bat le 14 ; si le Pavillon du Chouque est demandé, il reste hors atout et perd contre celui-ci. Carte spéciale, il reste toujours jouable.`,
                        "X_WILD15",
                    ),
                ),
                noteBlock(
                    "Tigrokoko, le 15 de Moon en entame et les 0/14 exigent une déclaration à la pose.",
                ),
            ],
        },
        {
            id: "scores",
            title: "Barèmes de score et bonus",
            lead: "Deux modes : Classique (défaut) et Rascal. Sauf mention contraire, les bonus ne comptent que si la mise est réussie.",
            stats: [
                { label: "Pli réussi · mise 2", value: "+40 pts" },
                { label: "Pli raté · mise 2, 1 pli", value: "−10 pts" },
                { label: "Mise 0 sur 5 cartes", value: "+50 pts" },
                { label: "Mise 0 ratée sur 5 cartes", value: "−50 pts" },
            ],
            blocks: [
                noteBlock(`Classique : ${SKULL_KING_SCORING_COPY.classic.help}`),
                noteBlock(`Rascal : ${SKULL_KING_SCORING_COPY.rascal.help}`),
                headingRows(
                    "Barèmes de manche",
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
                        "Pari de Gros Bob (pouvoir)",
                        "0, 10 ou 20 points pariés : +10 ou +20 si la mise de manche est exacte, −10 ou −20 sinon (même à 1 pli d'écart).",
                        "P_RASCAL",
                    ),
                ),
                headingRows(
                    "Bonus de cartes, captures et alliances",
                    row(
                        "14 standard capturé",
                        `+10 par 14 (${suitLabelFr("G")}, ${suitLabelFr("Y")} ou ${suitLabelFr("B")}), dans un pli gagné par le joueur.`,
                        "G14",
                    ),
                    row(
                        "14 Pavillon du Chouque capturé",
                        "+20, dans un pli gagné par le joueur.",
                        "K14",
                    ),
                    row(
                        "8 de la Marée capturé",
                        "+5 par 8 supplémentaire capturé.",
                        "G08X",
                    ),
                    row(
                        "7 de la Marée capturé",
                        "−5 par 7 supplémentaire capturé.",
                        "G07X",
                    ),
                    row(
                        "Sirène capturée par un Pirate",
                        "+20 par Sirène.",
                        "X_MERMAID_1",
                    ),
                    row(
                        "Pirate capturé par le Chouque",
                        "+30 par Pirate (y compris Tigrokoko déclarée Pirate).",
                        "X_SKULL_KING",
                    ),
                    row(
                        "Chouque capturé par une Sirène",
                        "+40 (une seule fois par pli).",
                        "X_MERMAID_2",
                    ),
                    row(
                        "Second du Chouque capturé par le Chouque ou une Sirène",
                        "+30 ; Kaponor (Second du Chouque) ne rapporte aucun bonus pour avoir capturé des Pirates.",
                        "X_FIRST_MATE",
                    ),
                    row(
                        "Alliance de l'Œuf de Kokoko",
                        "+20 au joueur de l'Œuf de Kokoko et +20 au gagnant du pli, uniquement si leurs DEUX mises sont exactes (jamais de demi-alliance, même au Rascal). Deux Œufs de Kokoko dans un pli = deux alliances distinctes. Œuf de Kokoko entamé suivi uniquement de Fuites : aucune alliance.",
                        "X_LOOT_1",
                    ),
                    row(
                        "Casier des Noyés",
                        "+20 par Créature marine détruite (Tortue Colossale de Moon, Baleine de Moon, Raie de Moon), quel que soit l'ordre.",
                        "X_DAVY_JONES",
                    ),
                ),
                noteBlock(
                    "Au Classique, une mise ratée fait perdre tous les bonus (y compris les 7/8 de la Marée et l'Œuf de Kokoko). Au Rascal, les bonus suivent le multiplicateur (100 %, 50 % ou 0) ligne par ligne avec Math.round (exemple : −5 à moitié = −2) ; l'Œuf de Kokoko reste soumis à la double mise exacte. Les cartes détruites ou non capturées ne rapportent rien.",
                ),
            ],
        },
        {
            id: "pouvoirs",
            title: "Pouvoirs des pirates",
            lead: "Option de salon « Pouvoirs des 5 pirates » : chaque pirate de base débloque son pouvoir quand il remporte lui-même le pli. Mamie Voudou et Kaponor (Second du Chouque) ont leur propre pouvoir dès que les cartes légendaires sont activées.",
            blocks: [
                headingRows(
                    "Les 7 pirates et leurs pouvoirs",
                    row(
                        "Jack Martel (rosie)",
                        "Désigner n'importe quel joueur, soi inclus, pour entamer le pli suivant.",
                        "P_ROSIE",
                    ),
                    row(
                        "Pilpoil (bendt)",
                        "Piocher 2 cartes dans la pioche non distribuée puis défausser 2 cartes face cachée (les cartes piochées peuvent être défaussées ; la main garde sa taille). Nécessite au moins 2 cartes dans la pioche non distribuée.",
                        "P_BENDT",
                    ),
                    row(
                        "Gros Bob (rascal)",
                        "Parie 0, 10 ou 20 points : le pari est gagné si sa mise de manche est exacte, perdu sinon (même à 1 pli d'écart).",
                        "P_RASCAL",
                    ),
                    row(
                        "Nomoon (juanita)",
                        "Regarder en privé les cartes de la pioche non distribuée de la manche, pour savoir ce qui n'est pas en jeu.",
                        "P_JUANITA",
                    ),
                    row(
                        "L'Égorgeur (harry)",
                        "Ajuster sa mise de ±1 (ou ne rien changer), dans la limite de 0 à cartes distribuées. Seul pouvoir utilisable après le dernier pli d'une manche.",
                        "P_HARRY",
                    ),
                    row(
                        "Mamie Voudou (mary)",
                        "Pirate des cartes légendaires. Choisir un joueur : une carte au hasard de sa main devra être jouée au pli suivant, quelles que soient la couleur demandée et les autres effets.",
                        "P_MARY",
                    ),
                    row(
                        "Kaponor, Second du Chouque (firstMate)",
                        "Quand il remporte un pli, son joueur peut copier les pouvoirs des Pirates capturés dans ce pli, un par un et dans l'ordre de son choix (Tigrokoko n'a pas de pouvoir ; les options de pouvoirs doivent être actives). Il ne gagne aucun bonus pour avoir capturé des Pirates.",
                        "X_FIRST_MATE",
                    ),
                ),
                noteBlock(
                    "Les pouvoirs sont optionnels et se déclenchent immédiatement après le pli gagné, uniquement si tu as joué le pirate vainqueur (pas si tu l'as capturé). Sauf L'Égorgeur, ils ne sont pas proposés au dernier pli de la manche. Kaponor ne copie que les pouvoirs utilisables à ce moment-là.",
                ),
            ],
        },
        {
            id: "cartes",
            title: "Cartes spéciales, avancées et légendaires",
            lead: "70 cartes de base (dont 5 pirates, 2 Sirènes, le Chouque, Tigrokoko, 5 Fuites et 56 numérotées), 4 cartes avancées (74 au total) et 19 cartes légendaires (93 au total).",
            cardGroups: [
                {
                    title: "Base · 70 cartes",
                    cards: [
                        { id: "X_ESCAPE_1", caption: "Nodkoko" },
                        { id: "P_ROSIE", caption: "Jack Martel" },
                        { id: "X_TIGER", caption: "Tigrokoko" },
                        { id: "X_SKULL_KING", caption: "Le Chouque" },
                        { id: "X_MERMAID_1", caption: "Servante de Moon" },
                        { id: "X_MERMAID_2", caption: "Moon" },
                        { id: "G14", caption: "Feuille de Vieux Grokoko 14" },
                        { id: "K14", caption: "Pavillon du Chouque 14" },
                    ],
                },
                {
                    title: "Avancées · 74 cartes",
                    cards: [
                        { id: "X_KRAKEN", caption: "La Tortue Colossale de Moon" },
                        { id: "X_WHALE", caption: "La Baleine de Moon" },
                        { id: "X_LOOT_1", caption: "Œuf de Kokoko" },
                    ],
                },
                {
                    title: "Légendaires · 93 cartes",
                    cards: [
                        { id: "G08X", caption: "8 de la Marée" },
                        { id: "G07X", caption: "7 de la Marée" },
                        { id: "G00_14", caption: "0/14 du Cycle de Moon" },
                        { id: "X_WILD15", caption: "Le 15 de Moon" },
                        { id: "P_MARY", caption: "Mamie Voudou" },
                        { id: "X_FIRST_MATE", caption: "Kaponor, Second du Chouque" },
                        { id: "X_STINGRAY", caption: "La Raie de Moon" },
                        { id: "X_WALK_PLANK", caption: "La Planche du Chouque" },
                        { id: "X_DAVY_JONES", caption: "Le Casier des Noyés" },
                        { id: "X_LAST_VOLLEY", caption: "La Dernière Salve du Chouque" },
                    ],
                },
            ],
            blocks: [
                paragraphBlock(
                    `Couleurs : ${SUIT_NAMES} sont les trois couleurs standards ; ${suitLabelFr("K")} est l'atout. Chaque couleur standard compte 1 à 14 en base, le Pavillon du Chouque également.`,
                ),
                paragraphBlock(
                    "Les cartes avancées et les cartes légendaires se combinent librement : 70 cartes (base), 74 (base + avancées), 89 (base + légendaires) ou 93 (les deux). 9 joueurs exigent les 93 cartes.",
                ),
                headingRows(
                    "Cartes de base · 70 cartes",
                    row(
                        "Fuites — Nodkoko, Grokoko Fuyard, Grokoko Peureux, Brume de Moon, Tikoko",
                        "Perdent contre toute autre carte ; si seules des Fuites (ou Tigrokoko-Fuite / Œuf de Kokoko) sont dans le pli, la première jouée gagne. Toujours jouables.",
                        "X_ESCAPE_1",
                    ),
                    row(
                        "Tigrokoko (Tigresse)",
                        "Déclare Pirate ou Fuite à la pose.",
                        "X_TIGER",
                    ),
                    row(
                        "Pirates de base — Jack Martel, Pilpoil, Gros Bob, Nomoon, L'Égorgeur",
                        "Battent les numérotées, l'atout et les Sirènes ; le premier Pirate joué gagne entre Pirates ; +20 par Sirène capturée.",
                        "P_ROSIE",
                    ),
                    row(
                        "Le Chouque",
                        "Bat les numérotées, tous les Pirates et Kaponor (Second du Chouque) ; seule la Sirène le bat ; +30 par Pirate capturé et +30 pour Kaponor capturé.",
                        "X_SKULL_KING",
                    ),
                    row(
                        "Sirènes — Servante de Moon, Moon",
                        "Battent les numérotées, Kaponor et le Chouque ; perdent contre les Pirates ; +40 en capturant le Chouque, +30 en capturant Kaponor.",
                        "X_MERMAID_1",
                    ),
                ),
                headingRows(
                    "Cartes avancées · option, 74 cartes",
                    row(
                        "Cartes avancées (option, 74 cartes)",
                        "Ajoutent La Tortue Colossale de Moon, La Baleine de Moon et 2 Œufs de Kokoko.",
                    ),
                    row(
                        "La Tortue Colossale de Moon",
                        "Détruit le pli entier : personne ne gagne, aucune carte n'est capturée. Le joueur qui aurait gagné sans les Créatures marines entame le suivant (si la Tortue Colossale de Moon et la Baleine de Moon sont jouées, on retire les deux pour ce calcul). En entame, aucune couleur à suivre ; joué après une couleur établie, les joueurs suivants suivent toujours cette couleur.",
                        "X_KRAKEN",
                    ),
                    row(
                        "La Baleine de Moon",
                        "Neutralise les cartes spéciales du pli (elles ne gagnent pas et ne rapportent rien) ; seules les numérotées comptent et la plus haute valeur gagne, égalité = première jouée. Si aucune numérotée n'est jouée, le pli est écarté et le joueur qui aurait gagné sans la Baleine de Moon entame le suivant. En entame, aucune couleur ; jouée après une couleur établie, on continue de la suivre. Si la Tortue Colossale de Moon et la Baleine de Moon sont dans le pli, la seconde jouée l'emporte : la première agit comme une Fuite ; Baleine seconde = règle Baleine, Tortue seconde = pli détruit et entameur = gagnant sans les deux.",
                        "X_WHALE",
                    ),
                    row(
                        "Œuf de Kokoko",
                        "Se joue comme une Fuite. Forme une alliance entre son joueur et le gagnant du pli : +20 à chacun si leurs deux mises sont exactes. Si l'Œuf de Kokoko est entamé et que tous les autres jouent des Fuites, le joueur de l'Œuf de Kokoko gagne le pli mais aucune alliance n'est créée. Deux Œufs de Kokoko = deux alliances distinctes.",
                        "X_LOOT_1",
                    ),
                ),
                headingRows(
                    "Cartes légendaires · option, 93 cartes",
                    row(
                        "Cartes légendaires (option, 93 cartes)",
                        "Ajoutent 19 cartes : 4 sept et 4 huit de la Marée, 4 cartes 0/14 du Cycle de Moon (une par couleur), le 15 de Moon, Mamie Voudou, Kaponor, la Raie de Moon, la Planche du Chouque, le Casier des Noyés et la Dernière Salve du Chouque.",
                    ),
                    row(
                        "7 et 8 de la Marée",
                        "Numérotées normales en 4 exemplaires par rang (égalité = première jouée). Capturer un 8 de la Marée : +5 chacun ; capturer un 7 de la Marée : −5 chacun.",
                        "G08X",
                    ),
                    row(
                        "0/14 du Cycle de Moon",
                        "Une carte par couleur ; déclarer 0 ou 14 à la pose, jamais de bonus de 14. Retirées à 2 joueurs.",
                        "G00_14",
                    ),
                    row(
                        "Le 15 de Moon",
                        "Valeur 15 et couleur joker parmi les trois couleurs standards, jamais le Pavillon du Chouque ; en entame, fixe la couleur demandée choisie ; sur couleur standard demandée, compte comme cette couleur et bat le 14 ; sur Pavillon du Chouque demandé, perd contre l'atout. Carte spéciale toujours jouable. Retiré à 2 joueurs.",
                        "X_WILD15",
                    ),
                    row(
                        "Mamie Voudou",
                        "Pirate : perd contre le Chouque et Kaponor, bat les Sirènes. Quand elle gagne un pli, force une carte au hasard de la main d'un joueur à être jouée au pli suivant.",
                        "P_MARY",
                    ),
                    row(
                        "Kaponor, Second du Chouque",
                        "Bat tous les Pirates ; perd contre les Sirènes et le Chouque. Quand il gagne un pli, copie les pouvoirs des Pirates capturés ; aucun bonus pour les Pirates qu'il capture ; s'il est capturé par le Chouque ou une Sirène, ceux-ci gagnent +30.",
                        "X_FIRST_MATE",
                    ),
                    row(
                        "La Raie de Moon (Raie tachetée)",
                        "Comme la Baleine de Moon, mais la plus petite valeur numérique gagne (égalité = première jouée) ; les spéciales et personnages ne peuvent pas gagner et sont neutralisés. En entame, aucune couleur ; en cours de pli, la couleur établie se suit. Si aucune numérotée, le pli est écarté et le joueur qui aurait gagné sans la Raie de Moon entame le suivant.",
                        "X_STINGRAY",
                    ),
                    row(
                        "La Planche du Chouque",
                        "Ne gagne jamais. Quand elle est jouée, son joueur retire un Pirate standard présent dans le pli (les 5 pirates de base ou Mamie Voudou ; ni Tigrokoko ni Kaponor). En entame, la couleur est déférée au joueur suivant ; ce n'est pas une Fuite. Si le Chouque gagne un pli où un Pirate a été retiré, pas de bonus pour ce Pirate. Retirée à 2 joueurs.",
                        "X_WALK_PLANK",
                    ),
                    row(
                        "Le Casier des Noyés",
                        "Ne gagne jamais. Détruit toutes les Créatures marines du pli (Tortue Colossale de Moon, Baleine de Moon, Raie de Moon) quel que soit l'ordre et neutralise leurs effets ; Le Casier des Noyés et les Créatures sont retirés, puis la plus haute carte restante gagne selon l'ordre du pli. S'il ne reste aucune carte gagnante, l'entameur initial du pli relance. +20 par Créature marine détruite par Le Casier des Noyés. En entame, la couleur est déférée au joueur suivant.",
                        "X_DAVY_JONES",
                    ),
                    row(
                        "La Dernière Salve du Chouque",
                        "Ne gagne jamais. Quand elle est jouée, son joueur pose une carte supplémentaire après le tour normal de tous, en suivant la couleur demandée. Il saute le dernier pli de la manche, sauf s'il a joué La Dernière Salve du Chouque lors de ce dernier pli ; s'il n'a plus qu'elle en main au dernier pli, aucune carte supplémentaire n'est jouée. En entame, la couleur est déférée au joueur suivant ; ce n'est pas une Fuite.",
                        "X_LAST_VOLLEY",
                    ),
                ),
                noteBlock(
                    "Créatures marines : La Tortue Colossale de Moon, La Baleine de Moon et La Raie de Moon. Quand plusieurs sont dans un pli, la dernière jouée applique son effet ; Le Casier des Noyés neutralise toutes les Créatures avant cet effet.",
                ),
            ],
        },
        {
            id: "chronos",
            title: "Chronos et réserve",
            lead: "Chaque phase a un temps limité, adapté au rythme choisi par l'hôte dans le salon. Le temps restant s'affiche dans le bandeau de la table.",
            stats: [
                { label: "Mise", value: `${TIMER.bid} s` },
                { label: "Carte", value: `${TIMER.card} s` },
                { label: "Pouvoirs", value: `${TIMER.ability} s` },
                { label: "Scores", value: `${TIMER.score} s` },
                { label: "Réserve", value: `${TIMER.reserve} s` },
            ],
            blocks: [
                headingRows(
                    "Chronos de base et rythme",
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
                headingRows(
                    "Réglages de table et presets",
                    row(
                        "Joueurs",
                        "De 2 à 9 joueurs. À 2 joueurs, le fantôme de Barbe-Grise complète la table et les Œufs de Kokoko, les 0/14, le 15 de Moon et la Planche du Chouque sont retirés. 9 joueurs exigent les cartes légendaires (93 cartes).",
                    ),
                    row(
                        "Mode de score",
                        `${SKULL_KING_SCORING_COPY.classic.label} (défaut) ou ${SKULL_KING_SCORING_COPY.rascal.label} ; Cannonball / Grapeshot n'existe qu'avec Rascal.`,
                    ),
                    ...PRESET_ROWS,
                ),
                headingRows("Options avancées", ...OPTION_ROWS),
                noteBlock(SKULL_KING_CANNONBALL_NOTE),
            ],
        },
        {
            id: "glossaire",
            title: "Glossaire",
            lead: "Vocabulaire utile pour lire la table et les comptes rendus.",
            blocks: [
                headingRows(
                    "Vocabulaire de la table",
                    row("Pli (Trick)", "Tour où chaque joueur pose une carte."),
                    row("Manche (Round)", "Distribution de 1 à 10 cartes par joueur ; 10 manches par partie, puis manches de départage en cas d'égalité au sommet."),
                    row("Mise (Bid)", "Nombre exact de plis annoncé par un joueur."),
                    row("Entameur (Leader)", "Joueur qui pose la première carte du pli."),
                    row("Couleur demandée (Lead suit)", "Couleur fixée par la première carte numérotée du pli."),
                    row("Atout (Trump)", "Noir/atout (Pavillon du Chouque), qui bat les couleurs standards."),
                    row("Chouque (Skull King)", "Capitaine pirate maudit : bat les numérotées, les Pirates et Kaponor ; seule la Sirène le bat."),
                    row("Fuite / Repli (Escape)", "Carte qui perd contre toute autre carte."),
                    row("Œuf de Kokoko (Loot)", "Fuite qui forme une alliance à +20 si les deux mises sont exactes."),
                    row("Créature marine (Sea Monster)", "La Tortue Colossale de Moon, La Baleine de Moon ou La Raie de Moon."),
                    row("Dernière salve (The Last Volley)", "La Dernière Salve du Chouque : carte supplémentaire après tous ; son joueur saute le dernier pli."),
                    row("Second (First Mate)", "Kaponor, Second du Chouque : bat les Pirates et copie les pouvoirs des Pirates capturés."),
                    row("Rascal scoring", "Barème 10 par carte, tout / moitié / rien selon l'écart de mise."),
                    row("Grapeshot / Cannonball", "Rascal standard / 15 par carte si la mise est exacte."),
                    row("Pioche non distribuée (Draw pile)", "Cartes face cachée retirées de la manche, utiles à Nomoon ou à Pilpoil."),
                    row("Réserve (Reserve)", "Temps de secours propre à chaque joueur et par partie en cas de dépassement du chrono de carte."),
                ),
            ],
        },
    ],
};
