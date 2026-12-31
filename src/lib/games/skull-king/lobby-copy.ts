/**
 * Skull King — textes du salon (création et récapitulatif du lobby).
 * Source unique des libellés et explications des options de partie.
 * Aucune I/O ; le moteur et le serveur n'en dépendent pas.
 */

import {
    SKULL_KING_TEMPO_FACTORS,
    SKULL_KING_TEMPO_LABELS,
    type SkullKingTempo,
} from "./protocol";
import type { ScoringMode, SkullKingConfig } from "./types";

export interface SkullKingScoringCopy {
    label: string;
    help: string;
}

export const SKULL_KING_SCORING_COPY: Record<ScoringMode, SkullKingScoringCopy> = {
    classic: {
        label: "Classique",
        help: "20 points par pli annoncé réussi, −10 par pli d'écart. Une mise à 0 réussie rapporte 10 points par carte.",
    },
    rascal: {
        label: "Rascal",
        help: "10 points par pli, moitié à 1 pli près, rien au-delà, jamais de malus. Plus souple et plus nerveux.",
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
        help: "Ajoute 4 cartes : le Kraken, la Baleine blanche et 2 Butins de guilde (74 cartes au total).",
        onLabel: "Activées",
        offLabel: "Désactivées",
    },
    includeExtension: {
        label: "Cartes légendaires (19 cartes en plus)",
        help: "Passe à 93 cartes : les 7 et 8 en double, le 0/14, le 15 joker, La Tisseuse, Le Second du Roi, La Raie des Abysses, La Planche, Le Casier de Davy Jones et La Dernière Salve.",
        onLabel: "Activées (93)",
        offLabel: "Désactivées",
    },
    piratePowers: {
        label: "Pouvoirs des 5 pirates",
        help: "Chaque pirate de base (La Marmitaine, Le Contrebandier, Le Parieur, L'Oracle, Le Colosse) a un pouvoir quand il gagne le pli.",
        onLabel: "Activés",
        offLabel: "Désactivés",
    },
    cannonball: {
        label: "Cannonball / Grapeshot",
        help: "Avec le score Rascal, chaque joueur choisit à chaque manche : Grapeshot (10 points par pli, moitié à 1 près) ou Cannonball (15 points par pli si la mise est exacte, 0 sinon).",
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

export function skullKingTempoLabel(tempo: SkullKingTempo): string {
    return SKULL_KING_TEMPO_LABELS[tempo];
}

export interface SkullKingSummaryRow {
    label: string;
    value: string;
}

/** Récapitulatif en lecture seule de la configuration d'une partie. */
export function describeSkullKingConfig(config: SkullKingConfig): SkullKingSummaryRow[] {
    const cards = config.includeExtension
        ? "93 cartes (base + avancées + légendaires)"
        : config.includeAdvanced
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
