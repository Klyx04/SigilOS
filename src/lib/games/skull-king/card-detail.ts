/**
 * Skull King — fiche lisible d'une carte (zoom de la main) : nom français,
 * famille, valeur et description courte du pouvoir ou de l'effet.
 * Module pur, sans I/O. Source de vérité : `catalog.ts`, le moteur et le plan
 * (`docs/plans/PLAN-SKULL-KING.md` §1.7).
 */

import {
    getCard,
    suitLabelFr,
    type CardDef,
    type CardId,
    type PiratePower,
} from "./catalog";

export interface SkullKingCardDetail {
    id: CardId;
    /** Nom français affiché (catalogue). */
    name: string;
    /** Famille lisible (couleur, pirate, sirène, créature marine...). */
    familyLabel: string;
    /** Valeur ou rang lisible. */
    valueLabel: string;
    /** Effet ou pouvoir de la carte en une ou deux phrases. */
    description: string;
}

const PIRATE_POWER_DESCRIPTIONS: Record<PiratePower, string> = {
    rosie:
        "Pouvoir de Jack Martel (s'il remporte le pli) : choisis n'importe quel joueur (toi inclus) pour entamer le pli suivant. Interdit au dernier pli.",
    bendt:
        "Pouvoir de Pilpoil (s'il remporte le pli) : pioche 2 cartes dans la pioche non distribuée et défausse 2 cartes face cachée. Interdit au dernier pli.",
    rascal:
        "Pouvoir de Gros Bob (s'il remporte le pli) : parie 0, 10 ou 20 points ; le pari est gagné si ta mise est exacte, perdu sinon. Interdit au dernier pli.",
    juanita:
        "Pouvoir de Nomoon (s'il remporte le pli) : regarde en privé les cartes non distribuées de la manche. Interdit au dernier pli.",
    harry:
        "Pouvoir de L'Égorgeur (s'il remporte le pli) : modifie ta mise de ±1 (ou ne change rien). Utilisable même après le dernier pli de la manche.",
    mary:
        "Pouvoir de Mamie Voudou (si elle remporte le pli) : choisis une carte au hasard dans la main de n'importe quel joueur (toi inclus), sans la regarder ; ce joueur devra la jouer au pli suivant.",
};

const PIRATE_BASE_DESCRIPTION =
    "Bat toutes les cartes numérotées (atout inclus) ; entre Pirates, le premier joué l'emporte. Capture chaque Sirène : +20.";

const ESCAPE_DESCRIPTION =
    "Se joue comme une Fuite : perd contre toute autre carte. Si toutes les cartes du pli sont des Fuites (ou une Tigresse déclarée Fuite), la première jouée remporte le pli.";

const CREATURE_LABEL = "Créature marine";

function familyLabelOf(card: CardDef): string {
    switch (card.family) {
        case "numbered":
            if (card.isTrump) return "Atout — Noir/atout (Pavillon du Chouque)";
            if (card.isExtension) return "Carte couleur — extension";
            return `Carte couleur — ${suitLabelFr(card.suit)}`;
        case "pirate":
            return card.isExtension ? "Pirate — extension" : "Pirate";
        case "mermaid":
            return "Sirène";
        case "skullKing":
            return "Chouque";
        case "tigress":
            return "Tigrokoko — Tigresse";
        case "escape":
            return "Fuite";
        case "loot":
            return "Butin — Œuf de Kokoko";
        case "kraken":
        case "whale":
        case "stingray":
            return CREATURE_LABEL;
        case "wild15":
            return "Carte joker — extension";
        case "second":
            return "Second du Chouque — extension";
        case "walkPlank":
            return "Planche du Chouque — extension";
        case "davyJones":
            return "Casier des Noyés — extension";
        case "lastVolley":
            return "Dernière Salve du Chouque — extension";
        default:
            return "Carte";
    }
}

function valueLabelOf(card: CardDef): string {
    if (card.kind === "number" && card.suit !== null) {
        if (card.isZeroFourteen) {
            return `${suitLabelFr(card.suit)} · 0 ou 14`;
        }
        return `${suitLabelFr(card.suit)} · rang ${card.rank}${card.isTrump ? " · atout" : ""}`;
    }
    if (card.isWild15) return "Valeur 15 · joker";
    if (card.isCreature) return `Carte spéciale · ${CREATURE_LABEL}`;
    return "Carte spéciale";
}

function numberedDescription(card: CardDef): string {
    if (card.isZeroFourteen) {
        return "À la pose, déclare 0 ou 14. Ne rapporte aucun bonus de 14 ; si plusieurs 14 sont à égalité, le premier joué l'emporte. Interdite à 2 joueurs.";
    }
    const base = card.isTrump
        ? "Carte atout : elle bat toutes les autres couleurs lorsqu'elle est jouée."
        : "Carte numérotée : elle suit la couleur demandée ; la plus haute carte de la couleur demandée (ou le plus haut atout) remporte le pli.";
    if (card.isExtension) {
        const bonus =
            card.rank === 8
                ? "Capturer un 8 rapporte +5 (si la mise est réussie)."
                : "Capturer un 7 retire 5 points (si la mise est réussie).";
        return `${base} Copie supplémentaire de l'extension, même valeur que le ${card.rank} de base. ${bonus}`;
    }
    if (card.rank === 14) {
        const bonus = card.suit === "K"
            ? "Capturer le 14 atout rapporte +20."
            : "Capturer le 14 rapporte +10.";
        return `${base} ${bonus}`;
    }
    return base;
}

function descriptionOf(card: CardDef): string {
    switch (card.family) {
        case "numbered":
            return numberedDescription(card);
        case "escape":
            return ESCAPE_DESCRIPTION;
        case "tigress":
            return "À la pose, déclare Pirate ou Fuite : la carte prend toutes les caractéristiques du rôle choisi (capturée par le Chouque pour +30 seulement si déclarée Pirate).";
        case "pirate": {
            if (card.id === "P_MARY" || card.power === "mary") {
                return `Pirate de l'extension : perd contre le Chouque, bat les Sirènes et capture chaque Sirène pour +20. ${PIRATE_POWER_DESCRIPTIONS.mary}`;
            }
            const power = card.power ? ` ${PIRATE_POWER_DESCRIPTIONS[card.power]}` : "";
            return `${PIRATE_BASE_DESCRIPTION}${power}`;
        }
        case "skullKing":
            return "Bat les cartes numérotées, les Pirates et Kaponor (Second du Chouque) ; seule une Sirène le bat. En présence d'un Pirate, d'une Sirène et du Chouque, la Sirène l'emporte. Capture chaque Pirate : +30.";
        case "mermaid":
            return "Bat les cartes numérotées, le Chouque et Kaponor ; perd contre les Pirates. Entre Sirènes, la première jouée l'emporte. Capture le Chouque : +40.";
        case "loot":
            return "Se joue comme une Fuite. Toi et le joueur qui capture le pli formez une alliance : si vous réussissez tous les deux votre mise, chacun gagne +20 ; sinon rien. Interdit à 2 joueurs.";
        case "kraken":
            return `${CREATURE_LABEL}. Détruit le pli entier : personne ne gagne, les cartes sont mises de côté. Le joueur qui aurait gagné le pli sans la Tortue Colossale de Moon entame le suivant. Joué après une couleur établie, les suivants suivent cette couleur.`;
        case "whale":
            return `${CREATURE_LABEL}. Détruit les cartes spéciales du pli ; les numérotées perdent leur couleur et la plus haute valeur l'emporte (première jouée en cas d'égalité). Si seules des spéciales ont été jouées, le pli est écarté et le joueur qui aurait gagné sans la Baleine de Moon entame le suivant.`;
        case "stingray":
            return `${CREATURE_LABEL}. Comme la Baleine de Moon, mais la plus petite carte numérotée l'emporte (première jouée en cas d'égalité). Les Pirates, Sirènes et le Chouque comptent comme des Fuites. Si seules des spéciales ont été jouées, le pli est écarté et le joueur qui aurait gagné sans la Raie de Moon entame le suivant.`;
        case "wild15":
            return "15 joker : représente le jaune, le bleu ou le vert (jamais le noir) avec la valeur 15. Si une couleur standard est demandée, joue comme cette couleur ; si le noir est demandé, perd contre l'atout. En tête de pli, choisis la couleur à la pose. Interdit à 2 joueurs.";
        case "second":
            return "Bat tous les Pirates ; perd contre les Sirènes et le Chouque. Quand il remporte un pli, tu peux utiliser les pouvoirs de tous les Pirates qu'il a capturés, dans l'ordre de ton choix. Ne rapporte aucun bonus pour avoir capturé des Pirates.";
        case "walkPlank":
            return "Planche du Chouque : ne gagne jamais le pli. À la pose, retire un Pirate standard présent dans le pli (tu choisis lequel). En tête de pli, la couleur est déférée au suivant. Interdite à 2 joueurs.";
        case "davyJones":
            return "Ne gagne jamais le pli. Détruit toutes les Créatures marines du pli (Tortue Colossale de Moon, Baleine de Moon, Raie de Moon), quel que soit l'ordre. Les Créatures et le Casier sont retirés, puis la plus haute carte restante l'emporte ; s'il ne reste aucune carte gagnante, l'entameur initial du pli relance. +20 par Créature marine capturée.";
        case "lastVolley":
            return "Ne gagne jamais le pli. Après que tous les autres ont joué, joue une carte supplémentaire en suivant les règles de couleur habituelles. Tu sautes le dernier pli de la manche, sauf si tu joues la Dernière Salve du Chouque lors du dernier pli. En tête de pli, la couleur est déférée au suivant.";
        default:
            return "Effet non documenté.";
    }
}

/**
 * Fiche lisible d'une carte. Un identifiant inconnu ne lève pas : il retombe
 * sur un libellé neutre pour ne jamais casser le zoom.
 */
export function getCardDetail(cardId: CardId): SkullKingCardDetail {
    let card: CardDef;
    try {
        card = getCard(cardId);
    } catch {
        return {
            id: cardId,
            name: cardId,
            familyLabel: "Carte",
            valueLabel: "Carte inconnue",
            description: "Cette carte n'est pas reconnue par le jeu.",
        };
    }
    return {
        id: card.id,
        name: card.nameFr,
        familyLabel: familyLabelOf(card),
        valueLabel: valueLabelOf(card),
        description: descriptionOf(card),
    };
}
