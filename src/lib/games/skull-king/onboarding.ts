/**
 * Skull King — parcours de découverte et pédagogie express.
 * Source unique des 5 micro-fiches, de la détection des concepts avancés
 * activés par une configuration et de la mémorisation locale par joueur.
 * Aucune I/O implicite : toutes les fonctions de stockage reçoivent leur
 * storage et tolèrent son absence ou ses erreurs.
 */

import { suitLabelFr } from "./catalog";
import {
    SKULL_KING_CANNONBALL_NOTE,
    SKULL_KING_OPTION_COPY,
    SKULL_KING_SCORING_COPY,
    type SkullKingOptionKey,
} from "./lobby-copy";
import { SKULL_KING_PRESETS } from "./protocol";
import type { SkullKingConfig } from "./types";

export type SkullKingOnboardingConceptId =
    | "pli-couleur"
    | "mise-score"
    | "cartes-speciales"
    | "cartes-avancees"
    | "modes-avances";

export interface SkullKingOnboardingConcept {
    id: SkullKingOnboardingConceptId;
    kicker: string;
    title: string;
    summary: string;
    example: string;
    keyPoints: readonly string[];
    /** Règles complètes réutilisées telles quelles depuis lobby-copy. */
    details: readonly string[];
}

const SUIT_G = suitLabelFr("G");
const SUIT_K = suitLabelFr("K");

export const SKULL_KING_ONBOARDING_CONCEPTS: readonly SkullKingOnboardingConcept[] = [
    {
        id: "pli-couleur",
        kicker: "Le pli",
        title: "Suivre la couleur demandée",
        summary:
            "Une manche se joue en plusieurs plis : chacun pose une carte à tour de rôle. Le premier numéroté posé fixe la couleur demandée. Si tu peux suivre cette couleur, tu dois le faire ; sinon, tu joues la carte de ton choix. Une carte spéciale reste toujours jouable.",
        example: `Couleur demandée : ${SUIT_G}. Tu dois poser une carte ${SUIT_G} si tu en as une. Le ${SUIT_K} (noir) est l'atout : un 2 noir bat un 14 d'une couleur standard.`,
        keyPoints: [
            "Le plus fort de la couleur demandée remporte le pli.",
            `L'atout (${SUIT_K}, noir) bat toutes les couleurs standards.`,
            "Sans la couleur demandée, joue ce que tu veux.",
        ],
        details: [],
    },
    {
        id: "mise-score",
        kicker: "La mise",
        title: "Annoncer exactement ses plis",
        summary:
            "Avant de jouer, chaque joueur annonce en secret le nombre exact de plis qu'il va remporter, de 0 à sa main. C'est un contrat : ni en dessous, ni au-dessus. À la fin de la manche, tu marques tes points selon le barème Classique.",
        example:
            "Mise 2 réussie = +40 points. Mise 2 mais 3 plis gagnés = −10 points. Mise 0 réussie = 10 points par carte distribuée.",
        keyPoints: [
            "Mise réussie : 20 points par pli annoncé.",
            "Écart d'un pli : −10 points par pli d'écart.",
            "Mise 0 ratée : −10 points par carte distribuée.",
        ],
        details: [SKULL_KING_SCORING_COPY.classic.help],
    },
    {
        id: "cartes-speciales",
        kicker: "Les personnages",
        title: "Pirates, Sirènes, Chouque et Tigrokoko",
        summary:
            "Les cartes spéciales battent les numérotées. Retiens le cycle : Pirate bat Sirène, Sirène bat le Chouque, le Chouque bat Pirate. Si un Pirate, une Sirène et le Chouque sont dans le même pli, la Sirène l'emporte.",
        example:
            "Le 14 d'une couleur est sa plus forte numérotée. La carte 0/14 du Cycle de Moon (légendaire) se déclare 0 ou 14 à la pose : déclarée 14, elle se joue comme un 14 de sa couleur ; déclarée 0, comme la plus faible. Tigrokoko (la Tigresse) se déclare Pirate ou Fuite. Les Fuites perdent contre tout le reste.",
        keyPoints: [
            "Pirate > Sirène > Chouque > atout > couleur demandée.",
            "Tigrokoko (la Tigresse) prend le rôle choisi à la pose : Pirate ou Fuite.",
            "Une carte spéciale ne suit pas la couleur demandée.",
        ],
        details: [],
    },
    {
        id: "cartes-avancees",
        kicker: "Cartes avancées",
        title: "Tortue Colossale de Moon, Baleine de Moon et Œuf de Kokoko",
        summary:
            "Trois cartes ajoutent des retournements de situation : la Tortue Colossale de Moon détruit tout le pli, la Baleine de Moon neutralise les cartes spéciales et ne laisse gagner que les numérotées, et l'Œuf de Kokoko se joue comme une Fuite en formant une alliance.",
        example:
            "Tortue Colossale de Moon posée : personne ne gagne le pli. Baleine de Moon : la plus haute carte numérotée gagne, même si un Pirate est présent. Œuf de Kokoko : +20 pour son joueur et +20 pour le gagnant du pli si leurs deux mises sont exactes.",
        keyPoints: [
            "Tortue Colossale de Moon : pli détruit, aucune carte capturée.",
            "Baleine de Moon : seules les numérotées comptent.",
            "Œuf de Kokoko : Fuite + alliance si les deux mises sont exactes.",
        ],
        details: [SKULL_KING_OPTION_COPY.includeAdvanced.help],
    },
    {
        id: "modes-avances",
        kicker: "Modes avancés",
        title: "Pouvoirs, Rascal, Cannonball et légendaires",
        summary:
            "Les modes avancés ajoutent des décisions, pas seulement des cartes. Quand ton pirate gagne un pli, son pouvoir peut se déclencher : désigner l'entameur, piocher et défausser, parier, regarder la pioche ou ajuster sa mise. Le score Rascal remplace les malus par 10 points par carte ; Cannonball laisse choisir 15 points par carte seulement si la mise est exacte. Les cartes légendaires complètent le paquet à 93 cartes.",
        example:
            "Preset Flibustier : cartes avancées + pouvoirs. Preset Capitaine du Chouque : 93 cartes, pouvoirs et cartes légendaires. Cannonball ne se joue qu'avec le score Rascal.",
        keyPoints: [
            "Un pouvoir se déclenche quand le pirate que tu as joué gagne le pli.",
            "Rascal : 10 points par carte si la mise est exacte, moitié à 1 pli d'écart, rien au-delà.",
            "Cannonball : 15 points par carte si la mise est exacte, 0 sinon.",
        ],
        details: [
            SKULL_KING_OPTION_COPY.piratePowers.help,
            SKULL_KING_SCORING_COPY.rascal.help,
            SKULL_KING_OPTION_COPY.cannonball.help,
            SKULL_KING_CANNONBALL_NOTE,
            SKULL_KING_OPTION_COPY.includeExtension.help,
        ],
    },
] as const;

export const SKULL_KING_ONBOARDING_CONCEPT_COUNT = SKULL_KING_ONBOARDING_CONCEPTS.length;

export type SkullKingAdvancedConceptId =
    | "includeAdvanced"
    | "includeExtension"
    | "piratePowers"
    | "rascal"
    | "cannonball";

export interface SkullKingAdvancedConcept {
    id: SkullKingAdvancedConceptId;
    label: string;
    help: string;
    /** Micro-fiche de découverte qui explique ce concept. */
    conceptId: SkullKingOnboardingConceptId;
}

const OPTION_CONCEPT: Record<SkullKingOptionKey, SkullKingOnboardingConceptId> = {
    includeAdvanced: "cartes-avancees",
    includeExtension: "modes-avances",
    piratePowers: "modes-avances",
    cannonball: "modes-avances",
};

function optionConcept(
    key: SkullKingOptionKey,
): SkullKingAdvancedConcept {
    const copy = SKULL_KING_OPTION_COPY[key];
    return {
        id: key,
        label: copy.label,
        help: copy.help,
        conceptId: OPTION_CONCEPT[key],
    };
}

/**
 * Liste les concepts activés au-delà du mode Classique (70 cartes, barème
 * Classique, sans pouvoir). L'ordre est stable pour les tests et l'affichage.
 */
export function listSkullKingAdvancedConcepts(
    config: SkullKingConfig,
): SkullKingAdvancedConcept[] {
    const concepts: SkullKingAdvancedConcept[] = [];
    if (config.includeAdvanced || config.includeExtension) {
        concepts.push(optionConcept("includeAdvanced"));
    }
    if (config.includeExtension) {
        concepts.push(optionConcept("includeExtension"));
    }
    if (config.piratePowers) {
        concepts.push(optionConcept("piratePowers"));
    }
    if (config.scoringMode === "rascal") {
        concepts.push({
            id: "rascal",
            label: SKULL_KING_SCORING_COPY.rascal.label,
            help: SKULL_KING_SCORING_COPY.rascal.help,
            conceptId: "modes-avances",
        });
    }
    if (config.scoringMode === "rascal" && config.cannonball) {
        concepts.push(optionConcept("cannonball"));
    }
    return concepts;
}

/** Vrai dès qu'une option dépasse le mode Classique de référence. */
export function requiresSkullKingOnboardingWarning(config: SkullKingConfig): boolean {
    return listSkullKingAdvancedConcepts(config).length > 0;
}

/**
 * Rappel pédagogique recommandé uniquement si la partie active des concepts
 * avancés et que le joueur n'a pas encore validé la découverte.
 */
export function shouldShowSkullKingAdvancedReminder(
    config: SkullKingConfig,
    onboardingSeen: boolean,
): boolean {
    return !onboardingSeen && requiresSkullKingOnboardingWarning(config);
}

/** Preset de référence associé à une configuration, sinon null. */
export function resolveSkullKingPresetId(
    config: SkullKingConfig,
): (typeof SKULL_KING_PRESETS)[number]["id"] | null {
    const match = SKULL_KING_PRESETS.find(
        (preset) =>
            preset.config.includeAdvanced === config.includeAdvanced &&
            preset.config.includeExtension === config.includeExtension &&
            preset.config.scoringMode === config.scoringMode &&
            preset.config.cannonball === config.cannonball &&
            preset.config.piratePowers === config.piratePowers,
    );
    return match?.id ?? null;
}

export const SKULL_KING_ONBOARDING_VERSION = 1 as const;
export const SKULL_KING_ONBOARDING_STORAGE_PREFIX = "skull-king:onboarding:v1";

export interface SkullKingOnboardingStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export interface SkullKingOnboardingRecord {
    version: typeof SKULL_KING_ONBOARDING_VERSION;
    seen: boolean;
    seenAt?: string;
}

export function normalizeSkullKingOnboardingPlayerKey(
    playerKey?: string | null,
): string {
    const trimmed = typeof playerKey === "string" ? playerKey.trim() : "";
    return trimmed ? trimmed.slice(0, 64) : "local";
}

/** Clé versionnée, isolée par joueur quand son identifiant est connu. */
export function skullKingOnboardingStorageKey(playerKey?: string | null): string {
    return `${SKULL_KING_ONBOARDING_STORAGE_PREFIX}:${normalizeSkullKingOnboardingPlayerKey(playerKey)}`;
}

/** Lecture tolérante : version inconnue, JSON cassé ou storage absent = non vu. */
export function readSkullKingOnboardingSeen(
    storage: SkullKingOnboardingStorage | null | undefined,
    playerKey?: string | null,
): boolean {
    if (!storage) return false;
    try {
        const raw = storage.getItem(skullKingOnboardingStorageKey(playerKey));
        if (!raw) return false;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return false;
        const record = parsed as Record<string, unknown>;
        return record.version === SKULL_KING_ONBOARDING_VERSION && record.seen === true;
    } catch {
        return false;
    }
}

/** Écrit la validation ; retourne false sans lever si le storage est indisponible. */
export function writeSkullKingOnboardingSeen(
    storage: SkullKingOnboardingStorage | null | undefined,
    playerKey?: string | null,
    now: Date = new Date(),
): boolean {
    if (!storage) return false;
    const record: SkullKingOnboardingRecord = {
        version: SKULL_KING_ONBOARDING_VERSION,
        seen: true,
        seenAt: now.toISOString(),
    };
    try {
        storage.setItem(
            skullKingOnboardingStorageKey(playerKey),
            JSON.stringify(record),
        );
        return true;
    } catch {
        return false;
    }
}
