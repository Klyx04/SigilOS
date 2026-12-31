/**
 * Skull King — textes du salon (création et récapitulatif du lobby).
 * Source unique des libellés et explications des options de partie.
 * Aucune I/O ; le moteur et le serveur n'en dépendent pas.
 */

import { DECK_SIZES } from "./catalog";
import {
    SKULL_KING_BOT_LEVELS,
    SKULL_KING_TEMPO_FACTORS,
    type BotLevel,
    type SkullKingTempo,
} from "./protocol";
import type { ScoringMode, SkullKingConfig } from "./types";

/** Taille de la pioche jouable selon les deux options indépendantes (70 / 74 / 89 / 93). */
export function skullKingDeckSize(
    config: Pick<SkullKingConfig, "includeAdvanced" | "includeExtension">,
): number {
    return (
        DECK_SIZES.base +
        (config.includeAdvanced ? DECK_SIZES.advanced - DECK_SIZES.base : 0) +
        (config.includeExtension ? DECK_SIZES.extensionOnly - DECK_SIZES.base : 0)
    );
}

export interface SkullKingScoringCopy {
    label: string;
    help: string;
}

export interface SkullKingBotLevelCopy {
    label: string;
    badge: string;
    help: string;
}

export const SKULL_KING_BOT_LEVEL_COPY: Record<BotLevel, SkullKingBotLevelCopy> = {
    mousse: {
        label: "Mousse (facile)",
        badge: "Bot Mousse",
        help: "Bot facile : joue une carte légale au hasard et mise simplement. Jamais classé.",
    },
    capitaine: {
        label: "Capitaine (avisé)",
        badge: "Bot Capitaine",
        help: "Bot avisé : vise sa mise et gère les couleurs. Jamais classé.",
    },
    amiral: {
        label: "Amiral (expert)",
        badge: "Bot Amiral",
        help: "Bot expert : simulations Monte-Carlo bornées à partir de sa seule vue. Jamais classé.",
    },
};

export const SKULL_KING_BOT_LEVEL_OPTIONS = SKULL_KING_BOT_LEVELS.map((level) => ({
    level,
    ...SKULL_KING_BOT_LEVEL_COPY[level],
}));

export const SKULL_KING_SCORING_COPY: Record<ScoringMode, SkullKingScoringCopy> = {
    classic: {
        label: "Classique",
        help: "20 points par pli annoncé réussi, −10 par pli d'écart. Mise à 0 réussie : 10 points par carte distribuée ; ratée : −10 par carte.",
    },
    rascal: {
        label: "Rascal",
        help: "10 points par carte distribuée si la mise est exacte, moitié à 1 pli d'écart (bonus compris), rien au-delà, jamais de malus. Plus souple et plus nerveux.",
    },
};

export type SkullKingOptionKey =
    | "includeAdvanced"
    | "includeExtension"
    | "piratePowers"
    | "cannonball";

export interface SkullKingOptionCopy {
    label: string;
    help: string;
    onLabel: string;
    offLabel: string;
}

export const SKULL_KING_OPTION_COPY: Record<SkullKingOptionKey, SkullKingOptionCopy> = {
    includeAdvanced: {
        label: "Cartes avancées",
        help: "Ajoute 4 cartes : la Tortue Colossale de Moon, la Baleine de Moon et 2 Œufs de Kokoko. Se combine librement avec les cartes légendaires (74 cartes seul, 93 avec les deux).",
        onLabel: "Activées",
        offLabel: "Désactivées",
    },
    includeExtension: {
        label: "Cartes légendaires (19 cartes en plus)",
        help: "Ajoute 19 cartes, cumulables avec les cartes avancées : 4 sept et 4 huit de la Marée, 4 cartes 0/14 du Cycle de Moon (une par couleur), le 15 de Moon, Mamie Voudou, Kaponor, la Raie de Moon, la Planche du Chouque, le Casier des Noyés et la Dernière Salve du Chouque (89 cartes seules, 93 avec les avancées).",
        onLabel: "Activées",
        offLabel: "Désactivées",
    },
    piratePowers: {
        label: "Pouvoirs des 5 pirates",
        help: "Chaque pirate de base (Jack Martel, Pilpoil, Gros Bob, Nomoon, L'Égorgeur) a un pouvoir quand il gagne le pli.",
        onLabel: "Activés",
        offLabel: "Désactivés",
    },
    cannonball: {
        label: "Cannonball / Grapeshot",
        help: "Avec le score Rascal, chaque joueur choisit à chaque manche : Grapeshot (10 points par carte distribuée, moitié à 1 pli d'écart) ou Cannonball (15 points par carte si la mise est exacte, 0 sinon).",
        onLabel: "Cannonball",
        offLabel: "Grapeshot",
    },
};

export const SKULL_KING_CANNONBALL_NOTE =
    "Disponible uniquement avec le mode de score Rascal.";

export const SKULL_KING_TEMPO_HINT =
    "Chaque phase a un chrono (mise, carte, pouvoir, scores) et le temps restant s'affiche dans le bandeau de la table. La réserve de carte est un temps de secours propre à chaque joueur et par partie, utilisé quand le chrono de carte est dépassé.";

export const SKULL_KING_TIMER_BASE_SECONDS = {
    bid: 30,
    card: 20,
    reserve: 30,
    ability: 20,
    score: 20,
} as const;

/** Détail lisible des chronos pour un rythme de salon (secondes arrondies). */
export function describeSkullKingTempo(tempo: SkullKingTempo): string {
    const factor = SKULL_KING_TEMPO_FACTORS[tempo];
    const seconds = (base: number) => Math.round(base * factor);
    const t = SKULL_KING_TIMER_BASE_SECONDS;
    return `Mise ${seconds(t.bid)} s · Carte ${seconds(t.card)} s + réserve ${seconds(t.reserve)} s · Pouvoirs ${seconds(t.ability)} s · Scores ${seconds(t.score)} s.`;
}

export interface SkullKingSummaryRow {
    label: string;
    value: string;
}

/** Récapitulatif en lecture seule de la configuration d'une partie. */
export function describeSkullKingConfig(config: SkullKingConfig): SkullKingSummaryRow[] {
    const count = skullKingDeckSize(config);
    const cards =
        count === 93
            ? "93 cartes (base + avancées + légendaires)"
            : count === 89
              ? "89 cartes (base + légendaires)"
              : count === 74
                ? "74 cartes (base + avancées)"
                : "70 cartes (base)";
    const score =
        config.scoringMode === "rascal"
            ? config.cannonball
                ? "Rascal avec choix Cannonball / Grapeshot"
                : "Rascal (Grapeshot)"
            : "Classique";
    return [
        { label: "Cartes", value: cards },
        { label: "Score", value: score },
        {
            label: "Pouvoirs des pirates",
            value: config.piratePowers ? "Activés" : "Désactivés",
        },
    ];
}
