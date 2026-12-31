/**
 * Protocole partagé client/serveur « Le Chouque — Skull King à la sauce SigilOS ».
 * Types purs uniquement : aucun secret, aucune main adverse, aucune logique serveur.
 */

import type { CardId } from "./catalog";
import { DEFAULT_SKULL_KING_CONFIG, type GameEvent, type SkullKingConfig } from "./types";
import type { PlayerView } from "./view";

export type SkullKingPresetId = "classique" | "capitaine" | "legende";

export interface SkullKingPreset {
    id: SkullKingPresetId;
    label: string;
    cards: string;
    description: string;
    config: SkullKingConfig;
}

export const SKULL_KING_PRESETS: readonly SkullKingPreset[] = [
    {
        id: "classique",
        label: "Mousse",
        cards: "70 cartes",
        description: "Règles de base 2024, sans pouvoir de pirate. Idéal pour découvrir l'Île de Moon.",
        config: { ...DEFAULT_SKULL_KING_CONFIG },
    },
    {
        id: "capitaine",
        label: "Flibustier",
        cards: "74 cartes + pouvoirs",
        description: "Tortue Colossale de Moon, Baleine de Moon, Œuf de Kokoko et pouvoirs des 5 pirates.",
        config: {
            includeAdvanced: true,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: true,
        },
    },
    {
        id: "legende",
        label: "Capitaine du Chouque",
        cards: "93 cartes + pouvoirs",
        description: "Cartes avancées + cartes légendaires, jusqu'à 9 joueurs (93 cartes).",
        config: {
            includeAdvanced: true,
            includeExtension: true,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: true,
        },
    },
] as const;

export const SKULL_KING_BOARD_DESKTOP = "/assets/games/skull-king/board/table-1600.webp";
export const SKULL_KING_BOARD_MOBILE = "/assets/games/skull-king/board/table-mobile-900.webp";
export const SKULL_KING_CARDS_BASE = "/assets/games/skull-king/cards/v1";

export type CardAssetSize = 280 | 420 | 560;

const CARD_ID_PATTERN = /^[A-Z0-9_]+$/;

/** URL locale d'une carte HD (v1). Toute entrée inconnue retombe sur le dos. */
export function cardAssetUrl(cardId: CardId, size: CardAssetSize): string {
    if (!CARD_ID_PATTERN.test(cardId)) return cardBackUrl(size);
    return `${SKULL_KING_CARDS_BASE}/${cardId}-${size}.webp`;
}

export function cardBackUrl(size: CardAssetSize): string {
    return `${SKULL_KING_CARDS_BASE}/card-back-${size}.webp`;
}

/** Petite icône de classe locale (embleme de siège, jamais un artwork Ankama généré). */
export function classAvatarUrl(seat: number): string {
    const safe = Number.isFinite(seat) ? Math.abs(Math.trunc(seat)) : 0;
    return `/assets/dofus/classes/${(safe % 12) + 1}.png`;
}

export const SKULL_KING_BOT_LEVELS = ["mousse", "capitaine", "amiral"] as const;
export type BotLevel = (typeof SKULL_KING_BOT_LEVELS)[number];

/** Rythme des chronos de salon (choisi par l'hôte dans le lobby). */
export type SkullKingTempo = "tranquille" | "normal" | "rapide";

export const SKULL_KING_TEMPO_FACTORS: Record<SkullKingTempo, number> = {
    tranquille: 2,
    normal: 1,
    rapide: 0.6,
};

export const SKULL_KING_TEMPO_LABELS: Record<SkullKingTempo, string> = {
    tranquille: "Tranquille (×2)",
    normal: "Normal (×1)",
    rapide: "Rapide (×0,6)",
};

export type SkullKingTimerKind = "bid" | "card" | "ability" | "score";

/** Chrono serveur : l'écran affiche `deadlineAt - (Date.now() + offset serveur)`. */
export interface SkullKingTimerMessage {
    kind: SkullKingTimerKind;
    deadlineAt: number;
    /** Siège concerné (tour de carte / pouvoir), sinon null. */
    seat: number | null;
    /** Durée totale de la phase (ms) : sert à l'anneau de chrono. */
    durationMs?: number;
    /** Pour kind "card" : réserve restante du joueur actif (ms, informative). */
    reserveMs?: number;
}

export interface SkullKingLobbyPlayerMessage {
    id: string;
    name: string;
    avatar: string | null;
    isBot: boolean;
    botLevel: BotLevel | null;
    ready: boolean;
    connected: boolean;
    isHost: boolean;
    /** Absent : un bot joue à sa place jusqu'à « Je reviens ». */
    absent: boolean;
    /** Départ volontaire en partie : siège tenu par un bot jusqu'à la fin. */
    left: boolean;
}

/** Avis système éphémère (jamais persisté, jamais de donnée sensible). */
export interface SkullKingNoticeMessage {
    kind: "HOST_TRANSFERRED";
    /** Pseudonyme du nouveau hôte (déjà visible dans la liste des joueurs). */
    hostName: string;
}

/** Bornes du chat de salon (miroir serveur/client, jamais dépassées). */
export const SKULL_KING_CHAT_MAX_LENGTH = 180;
export const SKULL_KING_CHAT_MAX_MESSAGES = 60;
export const SKULL_KING_CHAT_MIN_INTERVAL_MS = 800;
export const SKULL_KING_CHAT_AVATAR_MAX_LENGTH = 512;

const DISCORD_AVATAR_HOSTS = [
    "discordapp.com",
    "discordapp.net",
    "discord.com",
    "discord.gg",
] as const;

/**
 * Normalise l'avatar d'un expéditeur de chat : URL http(s) Discord ou chemin
 * local `/...`, borné en longueur. Tout le reste est ignoré (repli initiales).
 */
export function normalizeSkullKingChatAvatar(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (
        trimmed.length === 0 ||
        trimmed.length > SKULL_KING_CHAT_AVATAR_MAX_LENGTH ||
        /[\u0000-\u001F\u007F-\u009F\s]/u.test(trimmed)
    ) {
        return null;
    }
    if (trimmed.startsWith("/")) {
        return trimmed.startsWith("//") ? null : trimmed;
    }
    try {
        const url = new URL(trimmed);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        const host = url.hostname.toLowerCase();
        const allowed = DISCORD_AVATAR_HOSTS.some(
            (domain) => host === domain || host.endsWith(`.${domain}`),
        );
        return allowed ? trimmed : null;
    } catch {
        return null;
    }
}

/** Message de chat éphémère d'un salon (jamais persisté, jamais journalisé). */
export interface SkullKingChatMessage {
    /** Identifiant serveur unique dans le salon (déduplication client). */
    id: string;
    /** Identifiant du joueur, ou `null` pour un spectateur (anonymisé). */
    senderId: string | null;
    /** Pseudonyme borné de l'expéditeur. */
    name: string;
    /** Avatar borné (URL http(s) Discord ou chemin local), sinon null/absent. */
    avatar?: string | null;
    /** Texte borné (React échappe au rendu, aucune confiance côté client). */
    text: string;
    /** Horodatage serveur (ms). */
    at: number;
}

export interface SkullKingChatMessagePayload {
    message: SkullKingChatMessage;
}

export interface SkullKingChatHistoryPayload {
    messages: SkullKingChatMessage[];
}

export interface SkullKingStateMessage {
    roomId: string;
    status: "LOBBY" | "IN_GAME";
    /** Vue filtrée `viewFor` : jamais l'état complet ni les mains adverses. */
    view: PlayerView | null;
    lobby: {
        hostUserId: string;
        players: SkullKingLobbyPlayerMessage[];
        spectators: number;
        config: SkullKingConfig;
        tempo: SkullKingTempo;
        maxPlayers: number;
        canStart: boolean;
        you: {
            userId: string | null;
            isHost: boolean;
            isSpectator: boolean;
            playerId: string | null;
            ready: boolean;
        } | null;
    };
    /** Chrono de la phase en cours (IN_GAME), sinon null. */
    timer: SkullKingTimerMessage | null;
    /** Confirmations de l'écran des scores (identifiants de joueurs prêts). */
    scoreConfirmations: string[];
    /** Votes de revanche des joueurs humains actifs (GAME_END uniquement). */
    rematchVotes?: string[];
    /** Votes d'arrêt collectif des joueurs humains actifs (GAME_END uniquement). */
    abortVotes?: string[];
    /** Avis système éphémère (ex. transfert d'hôte), sinon null. */
    notice?: SkullKingNoticeMessage | null;
    serverTime: number;
}

/** Salon actif du joueur (bandeau « Reprendre ma partie »), jamais les données des autres. */
export interface SkullKingActiveRoomMessage {
    roomId: string;
    status: "LOBBY" | "IN_GAME";
    round: number | null;
    totalRounds: number | null;
    absent: boolean;
}

export interface SkullKingRoomSummary {
    roomId: string;
    hostName: string;
    playerCount: number;
    maxPlayers: number;
    status: "LOBBY";
    config: SkullKingConfig;
}

export interface SkullKingErrorPayload {
    code: string;
    message: string;
    retryable?: boolean;
}

export interface SkullKingEventPayload {
    event: GameEvent;
}

export type SkullKingPrivatePayload =
    | { kind: "peek"; cards: CardId[] }
    | { kind: "forced"; cardId: CardId };

const CHAT_CONTROL_PATTERN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u;

/** Normalise un texte de chat (LF, trim, bornes) ; `null` si vide, trop long ou interdit. */
export function normalizeSkullKingChatText(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const normalized = value
        .replace(/\r\n?/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    if (normalized.length === 0 || normalized.length > SKULL_KING_CHAT_MAX_LENGTH) return null;
    if (CHAT_CONTROL_PATTERN.test(normalized)) return null;
    return normalized;
}

/** Normalise un pseudonyme d'expéditeur (sans contrôle, borné à 40 caractères). */
export function normalizeSkullKingChatName(value: unknown): string {
    if (typeof value !== "string") return "Joueur";
    const cleaned = value
        .replace(/[\u0000-\u001F\u007F-\u009F]/gu, "")
        .trim()
        .slice(0, 40);
    return cleaned.length > 0 ? cleaned : "Joueur";
}

/** Fusionne deux listes de chat par identifiant, en gardant les 60 derniers messages. */
export function mergeSkullKingChatMessages(
    current: readonly SkullKingChatMessage[],
    incoming: readonly SkullKingChatMessage[],
): SkullKingChatMessage[] {
    if (incoming.length === 0) return [...current];
    const seen = new Set(current.map((message) => message.id));
    const merged = [...current];
    for (const message of incoming) {
        if (!message || typeof message.id !== "string" || seen.has(message.id)) continue;
        seen.add(message.id);
        merged.push(message);
    }
    return merged.length > SKULL_KING_CHAT_MAX_MESSAGES
        ? merged.slice(merged.length - SKULL_KING_CHAT_MAX_MESSAGES)
        : merged;
}

export const SKULL_KING_ERROR_MESSAGES = {
    FORBIDDEN: "Accès refusé : vous n'êtes pas membre de cette guilde.",
    INVALID_PAYLOAD: "Demande invalide.",
    RATE_LIMITED: "Trop de requêtes. Veuillez réessayer dans un instant.",
    ROOM_NOT_FOUND: "Salon introuvable.",
    WRONG_GUILD: "Ce salon n'appartient pas à votre guilde.",
    ROOM_LIMIT: "Trop de salons ouverts dans cette guilde.",
    ACTIVE_ROOM_LIMIT: "Vous avez déjà un salon actif dans cette guilde.",
    SPECTATORS_FULL: "Le nombre maximal de spectateurs est atteint.",
    SPECTATOR_READONLY: "Seuls les joueurs inscrits peuvent agir.",
} as const;
