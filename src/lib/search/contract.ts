/**
 * Contrat partagé du copilote de recherche Sigil (navigateur ↔ serveur).
 *
 * Source unique des types, bornes et domaines. Aucune requête, aucune logique
 * métier ici : uniquement ce que le client, le routeur, les outils et la route
 * API doivent respecter ensemble.
 *
 * Règle d'évolution : ce fichier change AVANT ses consommateurs (outils, UI,
 * tests). Toute borne ajoutée doit être couverte par
 * `tests/unit/search-contract.test.ts`.
 */
import { z } from "zod";

/** Route POST authentifiée qui exécute une recherche du copilote. */
export const COPILOT_ENDPOINT = "/api/search/copilot";

/** Bornes non négociables du copilote (budget serveur et taille des réponses). */
export const COPILOT_LIMITS = {
    minQueryLength: 1,
    maxQueryLength: 120,
    maxGuildIdLength: 20,
    maxDomainsPerQuery: 4,
    maxCards: 20,
    perDomainCards: 8,
    toolTimeoutMs: 450,
    suggestionsMax: 3,
    factsMax: 4,
} as const;

/**
 * Domaines interrogeables par le copilote.
 * God, VPS, secrets et autres guildes n'y figurent pas — et ne doivent jamais
 * y être ajoutés : l'absence structurelle est la première barrière de sécurité.
 */
export const COPILOT_DOMAINS = [
    "pages",
    "members",
    "guildRules",
    "services",
    "crafts",
    "loans",
    "builds",
    "events",
    "missions",
    "polls",
    "minigames",
    "dofusProgress",
    "rushProgress",
    "dungeons",
    "achievements",
    "docs",
    "gameData",
    "almanax",
    "resources",
    "commands",
    "changelog",
    "tracker",
] as const;

export type SearchDomainId = (typeof COPILOT_DOMAINS)[number];

/** Types de cartes affichables dans le fil du copilote. */
export const COPILOT_CARD_KINDS = [
    "page",
    "member",
    "doc",
    "item",
    "monster",
    "dungeon",
    "quest",
    "dofus",
    "build",
    "service",
    "loan",
    "event",
    "mission",
    "poll",
    "minigame",
    "resource",
    "command",
    "almanax",
    "changelog",
    "tracker",
] as const;

export type CopilotCardKind = (typeof COPILOT_CARD_KINDS)[number];

/** Éléments Dofus reconnus par les filtres de recherche (stuff, monstres…). */
export const SEARCH_ELEMENTS = ["eau", "feu", "terre", "air", "multi"] as const;

export type SearchElement = (typeof SEARCH_ELEMENTS)[number];

/** Périodes relatives comprises par le routeur d'intention. */
export const SEARCH_PERIODS = ["today", "tomorrow", "week", "weekend", "upcoming", "ongoing", "past"] as const;

export type SearchPeriod = (typeof SEARCH_PERIODS)[number];

/**
 * Filtres structurés extraits d'une phrase libre par le routeur d'intention.
 * Tous optionnels : un outil ne lit que ceux qui le concernent.
 */
export type SearchFilters = {
    elements?: SearchElement[];
    className?: string;
    level?: number;
    minLevel?: number;
    maxLevel?: number;
    author?: string;
    /** Nom de cible (objet, monstre, donjon, Dofus, service, zone…). */
    target?: string;
    dateFrom?: string;
    dateTo?: string;
    period?: SearchPeriod;
};

/** Résultat du routeur d'intention (pur, déterministe, testable). */
export type SearchIntent = {
    rawQuery: string;
    normalizedQuery: string;
    domains: SearchDomainId[];
    filters: SearchFilters;
    confidence: number;
};

export type CopilotFact = {
    label: string;
    value: string;
};

export type CopilotCard = {
    /** Identifiant stable et unique dans la réponse (`kind:id`). */
    id: string;
    kind: CopilotCardKind;
    domain: SearchDomainId;
    title: string;
    subtitle?: string;
    facts?: CopilotFact[];
    /** Chemin interne du dashboard (jamais une URL externe). */
    href: string;
    /** Asset Dofus existant (facultatif). */
    icon?: string;
};

export type CopilotSourceStatus = "ok" | "empty" | "timeout" | "error";

export type CopilotSource = {
    domain: SearchDomainId;
    status: CopilotSourceStatus;
    count: number;
};

export type CopilotResponse = {
    query: string;
    /** Phrase de réponse templatée (1–2 lignes max), jamais un texte libre inventé. */
    answer: string;
    /** Cartes triées par pertinence, plafonnées à `COPILOT_LIMITS.maxCards`. */
    cards: CopilotCard[];
    /** Domaines réellement autorisés puis interrogés, avec leur statut. */
    sources: CopilotSource[];
    suggestions: string[];
    /** Vrai si une partie des domaines a expiré, échoué ou été tronquée. */
    degraded: boolean;
};

export const COPILOT_ERROR_CODES = ["INVALID_QUERY", "UNAUTHENTICATED", "FORBIDDEN", "RATE_LIMITED", "INTERNAL"] as const;

export type CopilotErrorCode = (typeof COPILOT_ERROR_CODES)[number];

export type CopilotErrorResponse = {
    error: CopilotErrorCode;
};

export type CopilotApiResponse = CopilotResponse | CopilotErrorResponse;

/** Validation serveur de la requête du copilote (bornée, sans caractère de contrôle). */
export const copilotRequestSchema = z.object({
    query: z
        .string()
        .trim()
        .min(COPILOT_LIMITS.minQueryLength)
        .max(COPILOT_LIMITS.maxQueryLength)
        .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), "Caractère de contrôle interdit"),
    guildId: z
        .string()
        .max(COPILOT_LIMITS.maxGuildIdLength)
        .regex(/^\d{1,20}$/, "guildId invalide"),
});

export type CopilotRequest = z.infer<typeof copilotRequestSchema>;

export const EMPTY_COPILOT_RESPONSE: CopilotResponse = {
    query: "",
    answer: "",
    cards: [],
    sources: [],
    suggestions: [],
    degraded: false,
};

export function isCopilotErrorResponse(value: CopilotApiResponse): value is CopilotErrorResponse {
    return typeof value === "object" && value !== null && "error" in value;
}
