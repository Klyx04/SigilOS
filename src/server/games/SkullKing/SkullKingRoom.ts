/**
 * Le Roi des Crânes — salon autoritaire en mémoire (Socket.IO).
 *
 * Orchestre le moteur pur `src/lib/games/skull-king/**` : identité et guilde
 * fournies par `SkullKingManager`, aucune donnée secrète n'est jamais émise
 * (chaque socket reçoit `viewFor(state, userId)`, les spectateurs `viewFor(state, null)`).
 *
 * Chronos serveur : un seul minuteur par phase/salon, calculé depuis une échéance
 * absolue (`deadlineAt`, horloge injectable). Aucun `setInterval` par joueur.
 */

import { randomInt, randomUUID } from "node:crypto";
import type { Socket } from "socket.io";
import { logger } from "@/lib/logger";
import {
    buildFinishedMatchRecord,
    type SkullKingMatchRecord,
} from "./SkullKingMatchSummary";
import {
    applyAction,
    chooseAdmiralAction,
    chooseBid,
    chooseCaptainAction,
    chooseMousseAction,
    chooseSmallestLegalPlay,
    chooseTimeoutAbilityAction,
    createGame,
    DEFAULT_SKULL_KING_CONFIG,
    normalizeRng,
    SkullKingError,
    viewFor,
    type CardId,
    type GameEvent,
    type GameState,
    type PiratePower,
    type Rng,
    type RngInput,
    type SkullKingAction,
    type SkullKingConfig,
    type Stance,
    type StandardSuit,
    type TigressDeclaration,
    type ZeroFourteenValue,
} from "@/lib/games/skull-king";
import {
    SKULL_KING_CHAT_MAX_MESSAGES,
    SKULL_KING_CHAT_MIN_INTERVAL_MS,
    SKULL_KING_ERROR_MESSAGES,
    SKULL_KING_TEMPO_FACTORS,
    normalizeSkullKingChatAvatar,
    normalizeSkullKingChatName,
    normalizeSkullKingChatText,
    type BotLevel,
    type SkullKingActiveRoomMessage,
    type SkullKingChatMessage,
    type SkullKingChatMessagePayload,
    type SkullKingLobbyPlayerMessage,
    type SkullKingNoticeMessage,
    type SkullKingPrivatePayload,
    type SkullKingRoomSummary,
    type SkullKingStateMessage,
    type SkullKingTempo,
    type SkullKingTimerMessage,
} from "@/lib/games/skull-king/protocol";

const BOT_NAMES: Record<BotLevel, string> = {
    mousse: "Mousse",
    capitaine: "Capitaine",
    amiral: "Amiral",
};

const CONFIG_KEYS = new Set([
    "includeAdvanced",
    "includeExtension",
    "scoringMode",
    "cannonball",
    "piratePowers",
]);

/** Durées de base (ms) avant application du facteur de rythme du salon. */
export interface SkullKingTimings {
    /** Phase de mise (tous les joueurs). */
    bidMs: number;
    /** Tour de carte : base par tour. */
    cardMs: number;
    /** Réserve de temps par joueur et par partie (consommée par dépassement du base). */
    cardReserveMs: number;
    /** Pouvoir de pirate / choix Grapeshot-Cannonball. */
    abilityMs: number;
    /** Écran des scores. */
    scoreMs: number;
}

export const SKULL_KING_DEFAULT_TIMINGS: SkullKingTimings = Object.freeze({
    bidMs: 30_000,
    cardMs: 20_000,
    cardReserveMs: 30_000,
    abilityMs: 20_000,
    scoreMs: 20_000,
});

export const SKULL_KING_DEFAULT_TRICK_PAUSE_MS = 1_800;
/** Retournement simultané des mises (400 ms) puis lecture (1,5 s) avant les plis. */
export const SKULL_KING_DEFAULT_BID_REVEAL_PAUSE_MS = 1_900;
export const SKULL_KING_DEFAULT_DISCONNECT_GRACE_MS = 60_000;
export const SKULL_KING_BOT_DELAY_MIN_MS = 1_400;
export const SKULL_KING_BOT_DELAY_MAX_MS = 2_200;
export const MAX_SPECTATORS_PER_ROOM = 20;

export class SkullKingRoomError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
        super(message);
        this.name = "SkullKingRoomError";
        this.code = code;
    }
}

export function createCryptoRng(): Rng {
    return {
        nextInt(maxExclusive: number): number {
            return randomInt(maxExclusive);
        },
    };
}

/** Valide et fusionne une configuration de salon (mêmes contraintes que le moteur). */
export function mergeRoomConfig(
    base: SkullKingConfig,
    partial?: Partial<SkullKingConfig>,
): SkullKingConfig {
    if (partial === undefined) return { ...base };
    if (partial === null || typeof partial !== "object" || Array.isArray(partial)) {
        throw new SkullKingRoomError("INVALID_CONFIG", "Configuration de salon invalide.");
    }
    for (const key of Object.keys(partial)) {
        if (!CONFIG_KEYS.has(key)) {
            throw new SkullKingRoomError("INVALID_CONFIG", "Clé de configuration inconnue.");
        }
    }
    const merged: SkullKingConfig = {
        includeAdvanced: partial.includeAdvanced ?? base.includeAdvanced,
        includeExtension: partial.includeExtension ?? base.includeExtension,
        scoringMode: partial.scoringMode ?? base.scoringMode,
        cannonball: partial.cannonball ?? base.cannonball,
        piratePowers: partial.piratePowers ?? base.piratePowers,
    };
    if (
        typeof merged.includeAdvanced !== "boolean" ||
        typeof merged.includeExtension !== "boolean" ||
        typeof merged.cannonball !== "boolean" ||
        typeof merged.piratePowers !== "boolean"
    ) {
        throw new SkullKingRoomError("INVALID_CONFIG", "Drapeaux de configuration invalides.");
    }
    if (merged.scoringMode !== "classic" && merged.scoringMode !== "rascal") {
        throw new SkullKingRoomError("INVALID_CONFIG", "Mode de score invalide.");
    }
    if (merged.cannonball && merged.scoringMode !== "rascal") {
        throw new SkullKingRoomError(
            "INVALID_CONFIG",
            "Cannonball/Grapeshot exige le score Rascal.",
        );
    }
    return merged;
}

export function maxPlayersForConfig(config: SkullKingConfig): number {
    return config.includeAdvanced && config.includeExtension ? 9 : 8;
}

function isTempo(value: unknown): value is SkullKingTempo {
    return value === "tranquille" || value === "normal" || value === "rapide";
}

export interface SkullKingRoomHost {
    userId: string;
    userName: string;
    userAvatar?: string;
}

export interface SkullKingRoomIdentity {
    userId: string;
    userName: string;
    userAvatar?: string;
}

export interface SkullKingRoomOptions {
    id: string;
    guildId: string;
    host: SkullKingRoomHost;
    config?: Partial<SkullKingConfig>;
    rng?: RngInput;
    /** Délai fixe des bots (ms, 0 dans les tests) ; absent = 1,4–2,2 s variable via le RNG, mis à l'échelle du tempo. */
    botDelayMs?: number;
    now?: () => number;
    /** Pause d'affichage du dernier pli en TRICK_RESOLVE (ms) ; 0 dans les tests synchrones. */
    trickPauseMs?: number;
    /** Pause de révélation des mises en BID_REVEAL (ms, fixe : non mise à l'échelle du rythme) ; 0 dans les tests synchrones. */
    bidRevealPauseMs?: number;
    /** Durées de base injectables (ms, avant facteur de rythme). */
    timings?: Partial<SkullKingTimings>;
    /** Grâce après déconnexion en partie avant remplacement par un bot (ms). */
    disconnectGraceMs?: number;
    /** Rythme initial du salon. */
    tempo?: SkullKingTempo;
    /**
     * Hook optionnel appelé **une seule fois** quand la partie atteint `GAME_END`,
     * avec le résumé public prêt à persister. Absent : aucune écriture (salon en
     * mémoire seul, tests synchrones). Une erreur ou un rejet est journalisé sans
     * jamais casser la fin de partie.
     */
    onMatchFinished?: (record: SkullKingMatchRecord) => void | Promise<void>;
}

interface RoomPlayer {
    id: string;
    userId: string | null;
    name: string;
    avatar?: string;
    isBot: boolean;
    botLevel?: BotLevel;
    ready: boolean;
    connected: boolean;
    /** Absent : un bot joue à sa place jusqu'à « Je reviens ». */
    absent: boolean;
    /** Départ volontaire en partie : bot définitif jusqu'à la fin. */
    left: boolean;
    /** Réserve de temps restante (ms, déjà multipliée par le rythme). */
    reserveMs: number;
    /** Oublis consécutifs de tour de carte (remis à 0 sur pose manuelle). */
    consecutiveOmissions: number;
}

interface AttachedSocket {
    socket: Socket;
    userId: string | null;
    spectator: boolean;
    /** Pseudonyme résolu à l'attache (repli pour les spectateurs, sans userId). */
    name: string;
    /** Avatar résolu à l'attache (identité serveur, jamais envoyé par le client). */
    avatar?: string;
}

export interface SkullKingActionMeta {
    actionId?: string;
    expectedVersion?: number;
}

export interface SkullKingBidInput extends SkullKingActionMeta {
    value: number;
}

export interface SkullKingPlayCardInput extends SkullKingActionMeta {
    cardId: CardId;
    tigress?: TigressDeclaration;
    zeroFourteen?: ZeroFourteenValue;
    wildSuit?: StandardSuit;
}

export interface SkullKingStanceInput extends SkullKingActionMeta {
    stance: Stance;
}

export type SkullKingAbilityInput = SkullKingActionMeta &
    (
        | { kind: "use"; power?: PiratePower }
        | { kind: "skip" }
        | { kind: "choose-leader"; targetSeat: number }
        | { kind: "exchange"; discardCardIds: CardId[] }
        | { kind: "side-bet"; amount: 0 | 10 | 20 }
        | { kind: "peek" }
        | { kind: "adjust-bid"; delta: -1 | 0 | 1 }
        | { kind: "force-card"; targetSeat: number }
        | { kind: "walk-plank-target"; cardId: CardId }
    );

export class SkullKingRoom {
    public readonly id: string;
    private readonly guildId: string;
    private readonly rng: Rng;
    private readonly botDelayOption: number | null;
    private readonly now: () => number;
    private readonly trickPauseMs: number;
    private readonly bidRevealPauseMs: number;
    private readonly disconnectGraceMs: number;
    private readonly timings: SkullKingTimings;
    private readonly onMatchFinished?: (record: SkullKingMatchRecord) => void | Promise<void>;
    private currentMatchKey: string | null = null;
    private matchStartedAt = 0;
    private matchFinishedNotified = false;
    private readonly sockets = new Map<string, AttachedSocket>();
    private tempo: SkullKingTempo;
    private config: SkullKingConfig;
    private hostUserId: string;
    private players: RoomPlayer[] = [];
    private game: GameState | null = null;
    private phaseTimer: NodeJS.Timeout | null = null;
    private botTimer: NodeJS.Timeout | null = null;
    private trickTimer: NodeJS.Timeout | null = null;
    private activeTimer: SkullKingTimerMessage | null = null;
    private phaseKey: string | null = null;
    private phaseStartedAt: number | null = null;
    private scoringKey: string | null = null;
    private scoreConfirmations = new Set<string>();
    private rematchVotes = new Set<string>();
    private abortVotes = new Set<string>();
    private notice: SkullKingNoticeMessage | null = null;
    private chatHistory: SkullKingChatMessage[] = [];
    private chatSeq = 0;
    private readonly chatLastBySocket = new Map<string, number>();
    private readonly graceTimers = new Map<string, NodeJS.Timeout>();
    private botCounter = 0;
    private destroyed = false;

    constructor(
        _io: unknown,
        options: SkullKingRoomOptions,
    ) {
        if (!options || typeof options !== "object") {
            throw new SkullKingRoomError("INVALID_CONFIG", "Salon invalide.");
        }
        const tempo = options.tempo ?? "normal";
        if (!isTempo(tempo)) {
            throw new SkullKingRoomError("INVALID_CONFIG", "Rythme de salon invalide.");
        }
        const timings: SkullKingTimings = { ...SKULL_KING_DEFAULT_TIMINGS };
        for (const key of Object.keys(timings) as Array<keyof SkullKingTimings>) {
            const override = options.timings?.[key];
            if (override === undefined) continue;
            if (!Number.isFinite(override) || override < 0) {
                throw new SkullKingRoomError("INVALID_CONFIG", "Durée de chrono invalide.");
            }
            timings[key] = Math.trunc(override);
        }
        this.id = options.id;
        this.guildId = options.guildId;
        this.rng = normalizeRng(options.rng ?? createCryptoRng());
        this.botDelayOption =
            options.botDelayMs === undefined ? null : Math.max(0, Math.trunc(options.botDelayMs));
        this.now = options.now ?? (() => Date.now());
        this.trickPauseMs = Math.max(
            0,
            Math.trunc(options.trickPauseMs ?? SKULL_KING_DEFAULT_TRICK_PAUSE_MS),
        );
        this.bidRevealPauseMs = Math.max(
            0,
            Math.trunc(options.bidRevealPauseMs ?? SKULL_KING_DEFAULT_BID_REVEAL_PAUSE_MS),
        );
        this.disconnectGraceMs = Math.max(
            0,
            Math.trunc(options.disconnectGraceMs ?? SKULL_KING_DEFAULT_DISCONNECT_GRACE_MS),
        );
        this.timings = timings;
        this.tempo = tempo;
        this.onMatchFinished = options.onMatchFinished;
        this.hostUserId = options.host.userId;
        this.config = mergeRoomConfig({ ...DEFAULT_SKULL_KING_CONFIG }, options.config);
        this.players.push({
            id: options.host.userId,
            userId: options.host.userId,
            name: options.host.userName,
            avatar: options.host.userAvatar,
            isBot: false,
            ready: true,
            connected: true,
            absent: false,
            left: false,
            reserveMs: 0,
            consecutiveOmissions: 0,
        });
    }

    public getGuildId(): string {
        return this.guildId;
    }

    public getState(): "LOBBY" | "IN_GAME" {
        return this.game ? "IN_GAME" : "LOBBY";
    }

    public getGameState(): GameState | null {
        return this.game;
    }

    public isHost(userId: string): boolean {
        return this.hostUserId === userId;
    }

    public getTempo(): SkullKingTempo {
        return this.tempo;
    }

    public hasConnectedHumans(): boolean {
        return this.players.some((player) => !player.isBot && player.connected);
    }

    /**
     * Vrai si un socket non spectateur de ce membre est attaché au salon.
     * `excludeSocketId` évalue l'état après le détachement de ce socket.
     */
    public hasConnectedUser(userId: string, excludeSocketId?: string): boolean {
        for (const [socketId, entry] of this.sockets) {
            if (socketId === excludeSocketId) continue;
            if (!entry.spectator && entry.userId === userId) return true;
        }
        return false;
    }

    public getAttachedSocketIds(): string[] {
        return Array.from(this.sockets.keys());
    }

    /** Vrai si ce socket est attaché au salon en tant que joueur (jamais spectateur). */
    public isPlayerSocket(socketId: string): boolean {
        const entry = this.sockets.get(socketId);
        return entry !== undefined && !entry.spectator && entry.userId !== null;
    }

    public getPlayerCount(): number {
        return this.players.length;
    }

    public getMaxPlayers(): number {
        return maxPlayersForConfig(this.config);
    }

    public getPublicInfo(): SkullKingRoomSummary | null {
        if (this.game !== null || !this.hasConnectedHumans()) return null;
        const host = this.players.find((player) => !player.isBot && player.id === this.hostUserId);
        return {
            roomId: this.id,
            hostName: host?.name ?? "Membre",
            playerCount: this.players.length,
            maxPlayers: this.getMaxPlayers(),
            status: "LOBBY",
            config: { ...this.config },
        };
    }

    /** Salon actif du joueur (bandeau de reprise) ; jamais les données d'un autre joueur. */
    public getActiveInfoFor(userId: string): SkullKingActiveRoomMessage | null {
        if (this.destroyed) return null;
        const player = this.players.find((entry) => !entry.isBot && entry.id === userId);
        if (!player || player.left) return null;
        return {
            roomId: this.id,
            status: this.game ? "IN_GAME" : "LOBBY",
            round: this.game?.round ?? null,
            totalRounds: this.game?.totalRounds ?? null,
            absent: player.absent,
        };
    }

    /** Attache un socket joueur ou spectateur ; refuse une place si la partie court déjà. */
    public attachSocket(
        socket: Socket,
        identity: SkullKingRoomIdentity,
        spectate: boolean,
    ): void {
        if (this.destroyed) {
            throw new SkullKingRoomError("ROOM_NOT_FOUND", SKULL_KING_ERROR_MESSAGES.ROOM_NOT_FOUND);
        }
        const previous = this.sockets.get(socket.id);
        if (spectate) {
            const alreadySpectator = previous?.spectator === true;
            if (!alreadySpectator && this.countSpectators() >= MAX_SPECTATORS_PER_ROOM) {
                throw new SkullKingRoomError(
                    "SPECTATORS_FULL",
                    SKULL_KING_ERROR_MESSAGES.SPECTATORS_FULL,
                );
            }
            if (previous) this.removeSocketEntry(socket.id, false);
            const spectatorEntry: AttachedSocket = {
                socket,
                userId: null,
                spectator: true,
                name: normalizeSkullKingChatName(identity.userName),
                avatar: identity.userAvatar,
            };
            this.sockets.set(socket.id, spectatorEntry);
            this.broadcastState();
            this.emitChatHistoryTo(spectatorEntry);
            return;
        }
        const previousIsSamePlayer =
            previous !== undefined && !previous.spectator && previous.userId === identity.userId;
        if (!previousIsSamePlayer) {
            const seat = this.players.find(
                (player) => !player.isBot && player.id === identity.userId,
            );
            if (!seat) {
                if (this.game !== null) {
                    throw new SkullKingRoomError(
                        "ROOM_IN_PROGRESS",
                        "Une partie est en cours : seuls les joueurs inscrits peuvent se reconnecter.",
                    );
                }
                if (this.players.length >= this.getMaxPlayers()) {
                    throw new SkullKingRoomError("ROOM_FULL", "Ce salon est complet.");
                }
            }
            if (previous) this.removeSocketEntry(socket.id, false);
        }
        let existing = this.players.find(
            (player) => !player.isBot && player.id === identity.userId,
        );
        if (!existing) {
            if (this.game !== null) {
                throw new SkullKingRoomError(
                    "ROOM_IN_PROGRESS",
                    "Une partie est en cours : seuls les joueurs inscrits peuvent se reconnecter.",
                );
            }
            if (this.players.length >= this.getMaxPlayers()) {
                throw new SkullKingRoomError("ROOM_FULL", "Ce salon est complet.");
            }
            existing = {
                id: identity.userId,
                userId: identity.userId,
                name: identity.userName,
                avatar: identity.userAvatar,
                isBot: false,
                ready: false,
                connected: true,
                absent: false,
                left: false,
                reserveMs: 0,
                consecutiveOmissions: 0,
            };
            this.players.push(existing);
        } else {
            if (existing.left) {
                throw new SkullKingRoomError(
                    "PLAYER_LEFT",
                    "Vous avez quitté cette partie : le siège est tenu par un bot jusqu'à la fin.",
                );
            }
            const wasAbsent = existing.absent;
            const wasUnavailable = !existing.connected || existing.absent;
            existing.connected = true;
            existing.name = identity.userName;
            if (identity.userAvatar !== undefined) existing.avatar = identity.userAvatar;
            this.clearGraceTimer(identity.userId);
            if (wasUnavailable) {
                existing.absent = false;
                existing.consecutiveOmissions = 0;
                if (wasAbsent) {
                    // Retour après remplacement par un bot : le siège reprend un tour neuf.
                    // Une simple reconnexion dans la grâce conserve l'échéance d'origine.
                    const seat = this.seatOfUser(identity.userId);
                    if (seat !== null && this.isPersonalDeadlineForSeat(seat)) {
                        this.phaseKey = null;
                        this.phaseStartedAt = null;
                    }
                    if (this.game?.phase === "ROUND_SCORING") {
                        this.scoreConfirmations.delete(identity.userId);
                    }
                }
            }
        }
        const playerEntry: AttachedSocket = {
            socket,
            userId: identity.userId,
            spectator: false,
            name: normalizeSkullKingChatName(identity.userName),
            avatar: identity.userAvatar,
        };
        this.sockets.set(socket.id, playerEntry);
        if (this.game) this.scheduleTimers();
        this.broadcastState();
        this.emitChatHistoryTo(playerEntry);
    }

    /**
     * Détache un socket. En partie : simple déconnexion = 60 s de grâce puis bot ;
     * `voluntary: true` (événement `room:leave`) = départ définitif remplacé par un bot.
     */
    public detachSocket(socketId: string, options: { voluntary?: boolean } = {}): void {
        this.removeSocketEntry(socketId, true, options);
    }

    private removeSocketEntry(
        socketId: string,
        broadcast: boolean,
        options: { voluntary?: boolean } = {},
    ): void {
        const entry = this.sockets.get(socketId);
        if (!entry) return;
        this.sockets.delete(socketId);
        this.chatLastBySocket.delete(socketId);
        if (entry.spectator || !entry.userId) {
            if (broadcast) this.broadcastState();
            return;
        }
        const userId = entry.userId;
        const player = this.players.find((candidate) => !candidate.isBot && candidate.id === userId);
        if (!player) {
            if (broadcast) this.broadcastState();
            return;
        }
        if (options.voluntary && this.game !== null) {
            // Départ volontaire en partie : tous les onglets du joueur sont détachés,
            // le siège reste tenu par un bot jusqu'à la fin (définitif).
            for (const [otherId, other] of Array.from(this.sockets.entries())) {
                if (!other.spectator && other.userId === userId) {
                    other.socket.emit("skullking:error", {
                        code: "PLAYER_LEFT",
                        message: "Vous avez quitté cette partie : le siège est tenu par un bot jusqu'à la fin.",
                    });
                    this.sockets.delete(otherId);
                    this.chatLastBySocket.delete(otherId);
                }
            }
            player.connected = false;
            player.absent = true;
            player.left = true;
            player.consecutiveOmissions = 0;
            this.clearGraceTimer(userId);
            this.clearVotes();
            if (this.hostUserId === userId) this.transferHost();
            const seat = this.seatOfUser(userId);
            if (seat !== null && this.isPersonalDeadlineForSeat(seat)) {
                this.phaseKey = null;
                this.phaseStartedAt = null;
            }
            this.finalizeStateChange(this.game.events.length);
            return;
        }
        const stillAttached = Array.from(this.sockets.values()).some(
            (other) => !other.spectator && other.userId === userId,
        );
        if (stillAttached) return;
        player.connected = false;
        if (this.game === null) {
            const index = this.players.indexOf(player);
            if (index >= 0) this.players.splice(index, 1);
            this.clearVotes();
            if (this.hostUserId === userId) this.transferHost();
            this.broadcastState();
            return;
        }
        // Déconnexion en partie : 60 s de grâce, tour personnel suspendu, puis bot.
        this.armGraceTimer(userId);
        if (this.hostUserId === userId) this.transferHost();
        this.scheduleTimers();
        if (broadcast) this.broadcastState();
    }

    private countSpectators(): number {
        let count = 0;
        for (const entry of this.sockets.values()) {
            if (entry.spectator) count += 1;
        }
        return count;
    }

    public emitSyncTo(socketId: string): void {
        const entry = this.sockets.get(socketId);
        if (!entry) return;
        this.emitStateTo(entry);
        this.emitChatHistoryTo(entry);
    }

    /** Historique du chat de salon (lecture défensive, copie). */
    public getChatHistory(): SkullKingChatMessage[] {
        return this.chatHistory.map((message) => ({ ...message }));
    }

    /**
     * Message de chat libre d'un socket attaché (joueur ou spectateur).
     * Borné, débit limité par socket (800 ms) et diffusé aux seuls sockets du salon.
     */
    public postChat(socketId: string, rawText: unknown): SkullKingChatMessage {
        if (this.destroyed) {
            throw new SkullKingRoomError("ROOM_NOT_FOUND", SKULL_KING_ERROR_MESSAGES.ROOM_NOT_FOUND);
        }
        const entry = this.sockets.get(socketId);
        if (!entry) {
            throw new SkullKingRoomError(
                "NOT_IN_ROOM",
                "Vous n'êtes pas dans ce salon.",
            );
        }
        const text = normalizeSkullKingChatText(rawText);
        if (!text) {
            throw new SkullKingRoomError("INVALID_MESSAGE", "Message invalide.");
        }
        const now = this.now();
        const last = this.chatLastBySocket.get(socketId);
        if (last !== undefined && now - last < SKULL_KING_CHAT_MIN_INTERVAL_MS) {
            throw new SkullKingRoomError(
                "RATE_LIMITED",
                SKULL_KING_ERROR_MESSAGES.RATE_LIMITED,
            );
        }
        this.chatLastBySocket.set(socketId, now);
        const player = entry.spectator
            ? null
            : (this.players.find(
                  (candidate) => !candidate.isBot && candidate.id === entry.userId,
              ) ?? null);
        const name = normalizeSkullKingChatName(player?.name ?? entry.name);
        const avatar = normalizeSkullKingChatAvatar(player?.avatar ?? entry.avatar);
        this.chatSeq += 1;
        const message: SkullKingChatMessage = {
            id: `chat-${this.chatSeq}`,
            senderId: entry.spectator || !entry.userId ? null : entry.userId,
            name,
            avatar,
            text,
            at: now,
        };
        this.chatHistory.push(message);
        if (this.chatHistory.length > SKULL_KING_CHAT_MAX_MESSAGES) {
            this.chatHistory.splice(
                0,
                this.chatHistory.length - SKULL_KING_CHAT_MAX_MESSAGES,
            );
        }
        const payload: SkullKingChatMessagePayload = { message: { ...message } };
        for (const target of this.sockets.values()) {
            target.socket.emit("skullking:chat-message", payload);
        }
        // Jamais de journalisation du contenu (PII) : seul le compteur de salon reste interne.
        return message;
    }

    private emitChatHistoryTo(entry: AttachedSocket): void {
        entry.socket.emit("skullking:chat-history", { messages: this.getChatHistory() });
    }

    public setReady(userId: string, ready: boolean): void {
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "La partie a déjà commencé.");
        }
        const player = this.requireRoomPlayer(userId);
        player.ready = player.id === this.hostUserId ? true : ready;
        this.broadcastState();
    }

    public setTempo(userId: string, tempo: SkullKingTempo): void {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut choisir le rythme.");
        }
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "Le rythme est figé en partie.");
        }
        if (!isTempo(tempo)) {
            throw new SkullKingRoomError("INVALID_CONFIG", "Rythme de salon invalide.");
        }
        this.tempo = tempo;
        this.broadcastState();
    }

    public updateConfig(userId: string, partial: Partial<SkullKingConfig>): void {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut modifier la configuration.");
        }
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "La configuration est figée en partie.");
        }
        const next = mergeRoomConfig(this.config, partial);
        if (this.players.length > maxPlayersForConfig(next)) {
            throw new SkullKingRoomError(
                "ROOM_FULL",
                "Trop de joueurs pour cette configuration (retirez des joueurs ou des bots).",
            );
        }
        this.config = next;
        this.broadcastState();
    }

    public addBot(userId: string, level: BotLevel = "mousse"): void {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut ajouter un bot.");
        }
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "Impossible d'ajouter un bot en partie.");
        }
        if (this.players.length >= this.getMaxPlayers()) {
            throw new SkullKingRoomError("ROOM_FULL", "Ce salon est complet.");
        }
        this.botCounter += 1;
        let botId = `bot-${this.botCounter}`;
        while (this.players.some((player) => player.id === botId)) {
            this.botCounter += 1;
            botId = `bot-${this.botCounter}`;
        }
        this.players.push({
            id: botId,
            userId: null,
            name: BOT_NAMES[level],
            isBot: true,
            botLevel: level,
            ready: true,
            connected: true,
            absent: false,
            left: false,
            reserveMs: 0,
            consecutiveOmissions: 0,
        });
        this.broadcastState();
    }

    public removeBot(userId: string, botId: string): void {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut retirer un bot.");
        }
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "Impossible de retirer un bot en partie.");
        }
        const index = this.players.findIndex((player) => player.isBot && player.id === botId);
        if (index < 0) {
            throw new SkullKingRoomError("INVALID_TARGET", "Bot introuvable.");
        }
        this.players.splice(index, 1);
        this.broadcastState();
    }

    /** L'hôte exclut un invité humain du salon (jamais l'hôte, jamais un bot). */
    public kick(userId: string, targetId: string): string[] {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut exclure un invité.");
        }
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "Impossible d'exclure un joueur en partie.");
        }
        if (targetId === userId || targetId === this.hostUserId) {
            throw new SkullKingRoomError("INVALID_TARGET", "L'hôte ne peut pas s'exclure lui-même.");
        }
        const index = this.players.findIndex(
            (player) => !player.isBot && player.id === targetId,
        );
        if (index < 0) {
            throw new SkullKingRoomError("INVALID_TARGET", "Invité introuvable.");
        }
        const target = this.players[index];
        if (target.isBot) {
            throw new SkullKingRoomError("INVALID_TARGET", "Un bot se retire, il ne s'exclut pas.");
        }
        this.players.splice(index, 1);
        const detached: string[] = [];
        for (const [socketId, entry] of Array.from(this.sockets.entries())) {
            if (!entry.spectator && entry.userId === targetId) {
                entry.socket.emit("skullking:error", {
                    code: "KICKED",
                    message: "Vous avez été exclu du salon par l'hôte.",
                });
                this.sockets.delete(socketId);
                this.chatLastBySocket.delete(socketId);
                detached.push(socketId);
            }
        }
        this.clearGraceTimer(targetId);
        this.broadcastState();
        return detached;
    }

    /** Reprend le contrôle de son siège après une absence (« Je reviens »), idempotent. */
    public reclaim(userId: string): void {
        if (this.destroyed) {
            throw new SkullKingRoomError("ROOM_NOT_FOUND", SKULL_KING_ERROR_MESSAGES.ROOM_NOT_FOUND);
        }
        const player = this.requireRoomPlayer(userId);
        const wasAbsent = player.absent;
        let changed = false;
        if (!player.connected) {
            player.connected = true;
            changed = true;
        }
        if (player.absent) {
            player.absent = false;
            player.consecutiveOmissions = 0;
            changed = true;
        }
        this.clearGraceTimer(userId);
        if (!changed) return;
        if (wasAbsent) {
            const seat = this.seatOfUser(userId);
            if (seat !== null && this.isPersonalDeadlineForSeat(seat)) {
                this.phaseKey = null;
                this.phaseStartedAt = null;
            }
            if (this.game?.phase === "ROUND_SCORING") {
                this.scoreConfirmations.delete(userId);
            }
        }
        if (this.game) {
            this.scheduleTimers();
            this.broadcastState();
        }
    }

    public start(userId: string): void {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut lancer la partie.");
        }
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "La partie est déjà lancée.");
        }
        if (this.players.length < 2) {
            throw new SkullKingRoomError(
                "NOT_ENOUGH_PLAYERS",
                "Il faut au moins 2 joueurs (humains ou bots) pour lancer la partie.",
            );
        }
        if (this.players.length > this.getMaxPlayers()) {
            throw new SkullKingRoomError("ROOM_FULL", "Trop de joueurs pour cette configuration.");
        }
        const notReady = this.players.some(
            (player) => !player.isBot && player.id !== this.hostUserId && !player.ready,
        );
        if (notReady) {
            throw new SkullKingRoomError("PLAYERS_NOT_READY", "Tous les joueurs doivent être prêts.");
        }
        const host = this.players.find((player) => !player.isBot && player.id === this.hostUserId);
        if (!host) {
            throw new SkullKingRoomError("NOT_IN_ROOM", "Hôte introuvable dans le salon.");
        }
        const ordered = [host, ...this.players.filter((player) => player !== host)];
        this.players = ordered;
        this.clearActionTimers();
        this.resetGameTracking();
        this.notice = null;
        this.resetPlayersForNewGame();
        // Clé opaque par partie : idempotence de la persistance et rematch distinct.
        this.currentMatchKey = `${this.id}:${randomUUID()}`;
        this.matchStartedAt = this.now();
        this.matchFinishedNotified = false;
        let state: GameState;
        try {
            state = createGame({
                players: ordered.map((player) => ({
                    id: player.id,
                    name: player.name,
                    isBot: player.isBot,
                })),
                config: this.config,
                rng: this.rng,
            });
            state = applyAction(state, { type: "START_GAME", playerId: this.hostUserId }, this.rng);
        } catch (error) {
            if (error instanceof SkullKingError) throw error;
            throw new SkullKingRoomError("INVALID_PHASE", "Impossible de lancer la partie.");
        }
        this.game = state;
        this.finalizeStateChange(0);
    }

    public handleBid(userId: string, input: SkullKingBidInput): void {
        this.requireActiveHuman(userId);
        this.requireGame();
        const action: SkullKingAction = {
            type: "SUBMIT_BID",
            playerId: userId,
            bid: input.value,
        };
        // Idempotence conservée ; `expectedVersion` est ignoré pour la mise :
        // deux joueurs qui misent avec la même version de vue réussissent.
        if (input.actionId !== undefined) action.actionId = input.actionId;
        this.applyAndBroadcast(action);
    }

    public handlePlayCard(userId: string, input: SkullKingPlayCardInput): void {
        const player = this.requireActiveHuman(userId);
        const state = this.requireGame();
        const action: SkullKingAction & { type: "PLAY_CARD" } = {
            type: "PLAY_CARD",
            playerId: userId,
            cardId: input.cardId,
            ...this.metaOf(input),
        };
        if (input.tigress !== undefined) action.tigress = input.tigress;
        if (input.zeroFourteen !== undefined) action.zeroFourteen = input.zeroFourteen;
        if (input.wildSuit !== undefined) action.wildSuit = input.wildSuit;
        const overrun = this.computeTurnOverrun(state, userId);
        this.applyAndBroadcast(action, () => {
            player.consecutiveOmissions = 0;
            if (overrun !== null && overrun > 0) {
                player.reserveMs = Math.max(0, player.reserveMs - overrun);
            }
        });
    }

    public handleStance(userId: string, input: SkullKingStanceInput): void {
        this.requireActiveHuman(userId);
        this.requireGame();
        this.applyAndBroadcast({
            type: "CHOOSE_STANCE",
            playerId: userId,
            stance: input.stance,
            ...this.metaOf(input),
        });
    }

    public handleAbility(userId: string, input: SkullKingAbilityInput): void {
        this.requireActiveHuman(userId);
        this.requireGame();
        const meta = this.metaOf(input);
        let action: SkullKingAction;
        switch (input.kind) {
            case "use":
                action = {
                    type: "ABILITY_USE",
                    playerId: userId,
                    ...(input.power !== undefined ? { power: input.power } : {}),
                    ...meta,
                };
                break;
            case "skip":
                action = { type: "ABILITY_SKIP", playerId: userId, ...meta };
                break;
            case "choose-leader":
                action = {
                    type: "ABILITY_CHOOSE_LEADER",
                    playerId: userId,
                    targetSeat: input.targetSeat,
                    ...meta,
                };
                break;
            case "exchange":
                action = {
                    type: "ABILITY_EXCHANGE",
                    playerId: userId,
                    discardCardIds: [...input.discardCardIds],
                    ...meta,
                };
                break;
            case "side-bet":
                action = {
                    type: "ABILITY_SIDE_BET",
                    playerId: userId,
                    amount: input.amount,
                    ...meta,
                };
                break;
            case "peek":
                action = { type: "ABILITY_PEEK", playerId: userId, ...meta };
                break;
            case "adjust-bid":
                action = {
                    type: "ABILITY_ADJUST_BID",
                    playerId: userId,
                    delta: input.delta,
                    ...meta,
                };
                break;
            case "force-card":
                action = {
                    type: "ABILITY_FORCE_CARD",
                    playerId: userId,
                    targetSeat: input.targetSeat,
                    ...meta,
                };
                break;
            case "walk-plank-target":
                action = {
                    type: "CHOOSE_WALK_PLANK_TARGET",
                    playerId: userId,
                    cardId: input.cardId,
                    ...meta,
                };
                break;
            default: {
                throw new SkullKingRoomError("INVALID_ACTION", "Capacité inconnue.");
            }
        }
        this.applyAndBroadcast(action);
    }

    /**
     * Confirme l'écran des scores : chaque humain actif confirme (les bots/absents
     * sont confirmés automatiquement) ; `CONTINUE_ROUND` n'est appliqué qu'une fois
     * toutes les confirmations réunies (ou à l'expiration du chrono de score).
     */
    public handleContinueRound(userId: string, metaInput: SkullKingActionMeta = {}): void {
        this.requireActiveHuman(userId);
        const state = this.requireGame();
        if (state.phase !== "ROUND_SCORING") {
            if (metaInput.actionId && state.appliedActionIds.includes(metaInput.actionId)) return;
            throw new SkullKingRoomError("INVALID_PHASE", "La manche n'est pas en scoring.");
        }
        this.syncScoreConfirmations(state);
        if (this.scoreConfirmations.has(userId)) return;
        this.scoreConfirmations.add(userId);
        if (this.allHumansConfirmed(state)) {
            const action: SkullKingAction = { type: "CONTINUE_ROUND", playerId: userId };
            // `expectedVersion` ignoré pour la confirmation (clics simultanés tolérés).
            if (metaInput.actionId !== undefined) action.actionId = metaInput.actionId;
            this.applyAndBroadcast(action);
            if (this.game?.phase !== "ROUND_SCORING") this.scoreConfirmations.clear();
        } else {
            this.broadcastState();
        }
    }

    /**
     * Vote de revanche d'un joueur humain actif (fin de partie uniquement).
     * Les bots ne votent jamais ; le vote de l'hôte compte comme celui des autres.
     */
    public voteRematch(userId: string, vote: boolean): void {
        this.requireVoteContext(userId);
        if (vote) {
            this.rematchVotes.add(userId);
            this.abortVotes.delete(userId);
        } else {
            this.rematchVotes.delete(userId);
        }
        this.broadcastState();
    }

    /**
     * Vote d'arrêt collectif (fin de partie uniquement). Quand tous les joueurs
     * humains actifs ont voté pour l'arrêt, la table revient au salon et un
     * événement public `GAME_ABORTED` est émis.
     */
    public voteAbort(userId: string, vote: boolean): void {
        const state = this.requireVoteContext(userId);
        if (vote) {
            this.abortVotes.add(userId);
            this.rematchVotes.delete(userId);
        } else {
            this.abortVotes.delete(userId);
        }
        if (vote && this.allActiveHumansVoted(state, this.abortVotes)) {
            this.rematchVotes.clear();
            this.abortVotes.clear();
            this.resetToLobby();
            this.emitEventToAll({ type: "GAME_ABORTED" });
            this.broadcastState();
            return;
        }
        this.broadcastState();
    }

    /**
     * L'hôte relance la partie quand tous les joueurs humains actifs ont voté
     * pour la revanche (son propre appel vaut vote s'il ne l'a pas encore émis).
     */
    public rematch(userId: string): void {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut relancer une partie.");
        }
        const player = this.requireRoomPlayer(userId);
        if (player.left) {
            throw new SkullKingRoomError(
                "PLAYER_LEFT",
                "Vous avez quitté cette partie : le siège est tenu par un bot jusqu'à la fin.",
            );
        }
        if (player.absent) {
            throw new SkullKingRoomError(
                "PLAYER_ABSENT",
                "Vous êtes absent : reprenez le contrôle avec « Je reviens ».",
            );
        }
        if (!this.game || this.game.phase !== "GAME_END") {
            throw new SkullKingRoomError("GAME_NOT_ENDED", "La partie n'est pas terminée.");
        }
        const state = this.game;
        const activeHumans = this.activeHumanIds(state);
        const votes = new Set(this.rematchVotes);
        if (activeHumans.includes(userId)) votes.add(userId);
        if (!activeHumans.every((id) => votes.has(id))) {
            throw new SkullKingRoomError(
                "REMATCH_VOTES_REQUIRED",
                "Tous les joueurs humains actifs doivent voter pour la revanche.",
            );
        }
        this.rematchVotes.clear();
        this.abortVotes.clear();
        this.resetToLobby();
        this.emitEventToAll({ type: "REMATCH_STARTED" });
        this.broadcastState();
    }

    public destroy(): void {
        this.destroyed = true;
        this.matchFinishedNotified = true;
        this.currentMatchKey = null;
        this.clearActionTimers();
        this.clearGraceTimers();
        this.scoreConfirmations.clear();
        this.clearVotes();
        this.notice = null;
        this.activeTimer = null;
        this.game = null;
        this.sockets.clear();
        this.players = [];
        this.chatHistory = [];
        this.chatSeq = 0;
        this.chatLastBySocket.clear();
    }

    // ------------------------------------------------------------------
    // Internes : joueurs, hôtes, erreurs
    // ------------------------------------------------------------------

    private transferHost(): void {
        const previous = this.hostUserId;
        const next =
            this.players.find((player) => !player.isBot && player.connected && !player.left) ??
            this.players.find((player) => !player.isBot && !player.left);
        if (next) {
            this.hostUserId = next.id;
            next.ready = true;
            if (next.id !== previous) {
                this.notice = { kind: "HOST_TRANSFERRED", hostName: next.name };
            }
        }
        this.clearVotes();
    }

    private clearVotes(): void {
        this.rematchVotes.clear();
        this.abortVotes.clear();
    }

    /** Joueurs humains actifs de la partie (hors bots, départs et sièges joués par un bot). */
    private activeHumanIds(state: GameState): string[] {
        return state.players
            .filter((enginePlayer) => !enginePlayer.isBot)
            .map((enginePlayer) => enginePlayer.id)
            .filter((id) => {
                const roomPlayer = this.players.find(
                    (candidate) => !candidate.isBot && candidate.id === id,
                );
                return Boolean(roomPlayer && !roomPlayer.left && !roomPlayer.absent);
            });
    }

    private allActiveHumansVoted(state: GameState, votes: Set<string>): boolean {
        const humans = this.activeHumanIds(state);
        return humans.length > 0 && humans.every((id) => votes.has(id));
    }

    private requireVoteContext(userId: string): GameState {
        this.requireActiveHuman(userId);
        const state = this.requireGame();
        if (state.phase !== "GAME_END") {
            throw new SkullKingRoomError("GAME_NOT_ENDED", "La partie n'est pas terminée.");
        }
        const enginePlayer = state.players.find(
            (player) => player.id === userId && !player.isBot,
        );
        if (!enginePlayer) {
            throw new SkullKingRoomError(
                "SPECTATOR_READONLY",
                SKULL_KING_ERROR_MESSAGES.SPECTATOR_READONLY,
            );
        }
        return state;
    }

    /** Retour au salon (revanche ou arrêt collectif) : joueurs actifs conservés, votes purgés. */
    private resetToLobby(): void {
        this.clearActionTimers();
        this.resetGameTracking();
        this.notice = null;
        this.currentMatchKey = null;
        this.matchStartedAt = 0;
        this.matchFinishedNotified = false;
        this.game = null;
        this.chatHistory = [];
        this.chatSeq = 0;
        this.chatLastBySocket.clear();
        for (const entry of this.sockets.values()) {
            entry.socket.emit("skullking:chat-history", { messages: [] });
        }
        this.players = this.players.filter(
            (player) => player.isBot || (player.connected && !player.left),
        );
        for (const player of this.players) {
            if (player.isBot) {
                player.ready = true;
                player.connected = true;
            } else {
                player.ready = player.id === this.hostUserId;
            }
            player.absent = false;
            player.left = false;
            player.consecutiveOmissions = 0;
            player.reserveMs = 0;
        }
        if (!this.players.some((player) => !player.isBot && player.id === this.hostUserId)) {
            this.transferHost();
        }
    }

    private requireRoomPlayer(userId: string): RoomPlayer {
        const player = this.players.find((candidate) => !candidate.isBot && candidate.id === userId);
        if (!player) {
            throw new SkullKingRoomError(
                "SPECTATOR_READONLY",
                SKULL_KING_ERROR_MESSAGES.SPECTATOR_READONLY,
            );
        }
        return player;
    }

    /** Action de jeu : refuse un siège quitté ou joué par un bot de remplacement. */
    private requireActiveHuman(userId: string): RoomPlayer {
        const player = this.requireRoomPlayer(userId);
        if (player.left) {
            throw new SkullKingRoomError(
                "PLAYER_LEFT",
                "Vous avez quitté cette partie : le siège est tenu par un bot jusqu'à la fin.",
            );
        }
        if (player.absent) {
            throw new SkullKingRoomError(
                "PLAYER_ABSENT",
                "Vous êtes absent : reprenez le contrôle avec « Je reviens ».",
            );
        }
        return player;
    }

    private requireGame(): GameState {
        if (!this.game) {
            throw new SkullKingRoomError("NO_GAME", "La partie n'a pas commencé.");
        }
        return this.game;
    }

    private metaOf(input: SkullKingActionMeta): SkullKingActionMeta {
        const meta: SkullKingActionMeta = {};
        if (input.actionId !== undefined) meta.actionId = input.actionId;
        if (input.expectedVersion !== undefined) meta.expectedVersion = input.expectedVersion;
        return meta;
    }

    private seatOfUser(userId: string): number | null {
        const enginePlayer = this.game?.players.find((player) => player.id === userId);
        return enginePlayer ? enginePlayer.seat : null;
    }

    private isPersonalDeadlineForSeat(seat: number): boolean {
        const state = this.game;
        if (!state) return false;
        if (state.phase === "TRICK_PLAY" && state.turnSeat === seat) return true;
        if (state.phase === "ABILITY_PENDING" && state.pendingAbility?.playerId === seat) return true;
        return false;
    }

    private isBotControlled(player: RoomPlayer): boolean {
        return player.isBot || player.absent || player.left;
    }

    private resetGameTracking(): void {
        this.clearGraceTimers();
        this.scoreConfirmations.clear();
        this.clearVotes();
        this.scoringKey = null;
        this.phaseKey = null;
        this.phaseStartedAt = null;
        this.activeTimer = null;
    }

    private resetPlayersForNewGame(): void {
        const reserveMs = this.timings.cardReserveMs * SKULL_KING_TEMPO_FACTORS[this.tempo];
        for (const player of this.players) {
            player.reserveMs = reserveMs;
            player.consecutiveOmissions = 0;
            player.absent = false;
            player.left = false;
            if (player.isBot) {
                player.connected = true;
                player.ready = true;
            }
        }
    }

    // ------------------------------------------------------------------
    // Internes : application des actions, transitions, événements
    // ------------------------------------------------------------------

    private applyAndBroadcast(
        action: SkullKingAction,
        beforeFinalize?: (applied: GameState) => void,
    ): GameEvent[] {
        const current = this.requireGame();
        const previousEventCount = current.events.length;
        const next = applyAction(current, action, this.rng);
        if (next === current) {
            // Idempotence : actionId déjà appliqué, aucun changement de version.
            return [];
        }
        this.game = next;
        beforeFinalize?.(next);
        this.finalizeStateChange(previousEventCount);
        const finalState = this.game ?? next;
        return finalState.events.slice(previousEventCount);
    }

    private finalizeStateChange(previousEventCount: number): void {
        this.runAutoTransitions();
        const finalState = this.game;
        if (!finalState) {
            this.clearVotes();
            this.scheduleTimers();
            this.broadcastState();
            return;
        }
        if (finalState.phase !== "GAME_END") this.clearVotes();
        const newEvents = finalState.events.slice(previousEventCount);
        this.emitEvents(newEvents, finalState);
        this.emitPrivateForEvents(newEvents, finalState);
        this.scheduleTimers();
        this.broadcastState();
        // Après les émissions : une panne DB ne doit jamais empêcher la fin de partie.
        if (finalState.phase === "GAME_END") this.notifyMatchFinished(finalState);
    }

    /** Transmet une seule fois le résumé public de fin de partie au hook de persistance. */
    private notifyMatchFinished(state: GameState): void {
        if (this.matchFinishedNotified || this.destroyed) return;
        this.matchFinishedNotified = true;
        const hook = this.onMatchFinished;
        if (!hook) return;
        const record = buildFinishedMatchRecord({
            guildId: this.guildId,
            matchKey: this.currentMatchKey ?? `${this.id}:${randomUUID()}`,
            roomId: this.id,
            startedAt: this.matchStartedAt || this.now(),
            endedAt: this.now(),
            state,
            roomPlayers: this.players.map((player) => ({
                id: player.id,
                userId: player.isBot ? null : (player.userId ?? player.id),
                name: player.name,
                avatar: player.avatar ?? null,
                isBot: player.isBot,
                left: player.left,
                absent: player.absent,
            })),
        });
        if (!record) return;
        try {
            const outcome = hook(record);
            if (outcome && typeof (outcome as Promise<void>).then === "function") {
                void (outcome as Promise<void>).catch((error) => {
                    logger.error("[SkullKing] Persistance de fin de partie échouée", {
                        roomId: this.id,
                        error: error instanceof Error ? error.message : String(error),
                    });
                });
            }
        } catch (error) {
            logger.error("[SkullKing] Persistance de fin de partie échouée", {
                roomId: this.id,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    /** Transitions sans décision : plis, résolution, score (confirmation auto ou pause). */
    private runAutoTransitions(): void {
        let guard = 0;
        while (this.game && guard < 32) {
            guard += 1;
            const state = this.game;
            if (
                state.phase === "BID_REVEAL" &&
                !(state.config.scoringMode === "rascal" && state.config.cannonball)
            ) {
                if (this.bidRevealPauseMs > 0) break;
                this.game = applyAction(
                    state,
                    { type: "BEGIN_TRICKS", playerId: state.hostPlayerId },
                    this.rng,
                );
                continue;
            }
            if (state.phase === "ROUND_SCORING") {
                this.syncScoreConfirmations(state);
                if (this.allHumansConfirmed(state)) {
                    this.game = applyAction(
                        state,
                        { type: "CONTINUE_ROUND", playerId: state.hostPlayerId },
                        this.rng,
                    );
                    this.scoreConfirmations.clear();
                    continue;
                }
                break;
            }
            if (state.phase === "TRICK_RESOLVE") {
                if (this.trickPauseMs <= 0) {
                    this.game = applyAction(
                        state,
                        { type: "RESOLVE_TRICK", playerId: state.hostPlayerId },
                        this.rng,
                    );
                    continue;
                }
                break;
            }
            break;
        }
    }

    private syncScoreConfirmations(state: GameState): void {
        const key = `score:${state.round}`;
        if (this.scoringKey !== key) {
            this.scoringKey = key;
            this.scoreConfirmations.clear();
        }
        for (const enginePlayer of state.players) {
            const roomPlayer = this.players.find((player) => player.id === enginePlayer.id);
            if (
                enginePlayer.isBot ||
                !roomPlayer ||
                roomPlayer.isBot ||
                roomPlayer.absent ||
                roomPlayer.left
            ) {
                this.scoreConfirmations.add(enginePlayer.id);
            }
        }
    }

    private allHumansConfirmed(state: GameState): boolean {
        return state.players.every((enginePlayer) => {
            const roomPlayer = this.players.find((player) => player.id === enginePlayer.id);
            if (
                enginePlayer.isBot ||
                !roomPlayer ||
                roomPlayer.isBot ||
                roomPlayer.absent ||
                roomPlayer.left
            ) {
                return true;
            }
            return this.scoreConfirmations.has(enginePlayer.id);
        });
    }

    // ------------------------------------------------------------------
    // Internes : bots de remplacement et délais
    // ------------------------------------------------------------------

    private botDelay(): number {
        if (this.botDelayOption !== null) return this.botDelayOption;
        const span = SKULL_KING_BOT_DELAY_MAX_MS - SKULL_KING_BOT_DELAY_MIN_MS + 1;
        const base = SKULL_KING_BOT_DELAY_MIN_MS + this.rng.nextInt(span);
        return Math.max(0, Math.round(base * SKULL_KING_TEMPO_FACTORS[this.tempo]));
    }

    private pickBotActor(state: GameState): RoomPlayer | null {
        const findRoomPlayer = (playerId: string) =>
            this.players.find((entry) => entry.id === playerId) ?? null;
        if (state.phase === "BIDDING") {
            for (const player of state.players) {
                if (player.bidSubmitted) continue;
                const roomPlayer = findRoomPlayer(player.id);
                if (player.isBot || (roomPlayer && this.isBotControlled(roomPlayer))) {
                    return roomPlayer;
                }
            }
            return null;
        }
        if (state.phase === "BID_REVEAL") {
            if (!(state.config.scoringMode === "rascal" && state.config.cannonball)) return null;
            for (const player of state.players) {
                if (player.stanceChosen) continue;
                const roomPlayer = findRoomPlayer(player.id);
                if (player.isBot || (roomPlayer && this.isBotControlled(roomPlayer))) {
                    return roomPlayer;
                }
            }
            return null;
        }
        if (state.phase === "TRICK_PLAY") {
            if (state.turnSeat === null) return null;
            const current = state.players.find((player) => player.seat === state.turnSeat);
            if (!current) return null;
            const roomPlayer = findRoomPlayer(current.id);
            if (current.isBot || (roomPlayer && this.isBotControlled(roomPlayer))) {
                return roomPlayer;
            }
            return null;
        }
        if (state.phase === "ABILITY_PENDING") {
            const prompt = state.pendingAbility;
            if (!prompt) return null;
            const current = state.players.find((player) => player.seat === prompt.playerId);
            if (!current) return null;
            const roomPlayer = findRoomPlayer(current.id);
            if (current.isBot || (roomPlayer && this.isBotControlled(roomPlayer))) {
                return roomPlayer;
            }
            return null;
        }
        return null;
    }

    private chooseActionForBot(state: GameState, actor: RoomPlayer): SkullKingAction | null {
        const level: BotLevel = actor.isBot ? (actor.botLevel ?? "mousse") : "capitaine";
        if (level === "amiral") return chooseAdmiralAction(state, actor.id, this.rng);
        if (level === "capitaine") return chooseCaptainAction(state, actor.id, this.rng);
        return chooseMousseAction(state, actor.id, this.rng);
    }

    // ------------------------------------------------------------------
    // Internes : chronos (un seul minuteur par phase, échéance absolue)
    // ------------------------------------------------------------------

    private clearActionTimers(): void {
        if (this.phaseTimer) {
            clearTimeout(this.phaseTimer);
            this.phaseTimer = null;
        }
        if (this.botTimer) {
            clearTimeout(this.botTimer);
            this.botTimer = null;
        }
        if (this.trickTimer) {
            clearTimeout(this.trickTimer);
            this.trickTimer = null;
        }
    }

    private scheduleTimers(): void {
        this.clearActionTimers();
        this.activeTimer = null;
        const state = this.game;
        if (this.destroyed || !state) {
            this.phaseKey = null;
            this.phaseStartedAt = null;
            return;
        }
        const factor = SKULL_KING_TEMPO_FACTORS[this.tempo];
        const now = this.now();
        const anchor = (key: string): number => {
            if (this.phaseKey !== key || this.phaseStartedAt === null) {
                this.phaseKey = key;
                this.phaseStartedAt = now;
            }
            return this.phaseStartedAt;
        };
        const armPhase = (callback: () => void, deadlineAt: number) => {
            const delay = Math.max(0, deadlineAt - this.now());
            this.phaseTimer = setTimeout(() => {
                this.phaseTimer = null;
                callback();
            }, delay);
            this.phaseTimer.unref?.();
        };
        const armTrick = (callback: () => void, delayMs: number) => {
            this.trickTimer = setTimeout(() => {
                this.trickTimer = null;
                callback();
            }, Math.max(0, delayMs));
            this.trickTimer.unref?.();
        };
        const armBot = (delayMs: number) => {
            this.botTimer = setTimeout(() => {
                this.botTimer = null;
                this.handleBotTimer();
            }, Math.max(0, delayMs));
            this.botTimer.unref?.();
        };

        switch (state.phase) {
            case "BIDDING": {
                const durationMs = this.timings.bidMs * factor;
                const deadlineAt = anchor(`bid:${state.round}`) + durationMs;
                this.activeTimer = { kind: "bid", deadlineAt, seat: null, durationMs };
                armPhase(() => this.handleBidTimeout(), deadlineAt);
                if (this.pickBotActor(state)) armBot(this.botDelay());
                break;
            }
            case "BID_REVEAL": {
                if (state.config.scoringMode === "rascal" && state.config.cannonball) {
                    const durationMs = this.timings.abilityMs * factor;
                    const deadlineAt = anchor(`stance:${state.round}`) + durationMs;
                    this.activeTimer = { kind: "ability", deadlineAt, seat: null, durationMs };
                    armPhase(() => this.handleStanceTimeout(), deadlineAt);
                    if (this.pickBotActor(state)) armBot(this.botDelay());
                } else if (this.bidRevealPauseMs > 0) {
                    const deadlineAt =
                        anchor(`reveal:${state.round}`) + this.bidRevealPauseMs;
                    this.activeTimer = null;
                    armTrick(() => this.handleBidRevealTimeout(), deadlineAt - this.now());
                }
                break;
            }
            case "TRICK_PLAY": {
                if (state.turnSeat === null) break;
                const enginePlayer = state.players.find((player) => player.seat === state.turnSeat);
                if (!enginePlayer) break;
                const roomPlayer = this.players.find((player) => player.id === enginePlayer.id);
                if (!roomPlayer) break;
                if (this.isBotControlled(roomPlayer)) {
                    const delay = this.botDelay();
                    this.activeTimer = {
                        kind: "card",
                        deadlineAt: now + delay,
                        seat: enginePlayer.seat,
                        durationMs: delay,
                    };
                    armBot(delay);
                    break;
                }
                if (!roomPlayer.connected) {
                    // Grâce de déconnexion : le tour personnel est suspendu.
                    this.activeTimer = null;
                    break;
                }
                const reserveMs = Math.max(0, roomPlayer.reserveMs);
                const durationMs = this.timings.cardMs * factor + reserveMs;
                const deadlineAt =
                    anchor(`card:${state.version}:${enginePlayer.seat}`) + durationMs;
                this.activeTimer = {
                    kind: "card",
                    deadlineAt,
                    seat: enginePlayer.seat,
                    durationMs,
                    reserveMs,
                };
                armPhase(() => this.handleCardTimeout(), deadlineAt);
                break;
            }
            case "ABILITY_PENDING": {
                const prompt = state.pendingAbility;
                if (!prompt) break;
                const roomPlayer = this.players.find(
                    (player) =>
                        player.id ===
                        state.players.find((enginePlayer) => enginePlayer.seat === prompt.playerId)?.id,
                );
                if (roomPlayer && this.isBotControlled(roomPlayer)) {
                    const delay = this.botDelay();
                    this.activeTimer = {
                        kind: "ability",
                        deadlineAt: now + delay,
                        seat: prompt.playerId,
                        durationMs: delay,
                    };
                    armBot(delay);
                    break;
                }
                if (roomPlayer && !roomPlayer.connected) {
                    this.activeTimer = null;
                    break;
                }
                const durationMs = this.timings.abilityMs * factor;
                const deadlineAt = anchor(`ability:${state.version}`) + durationMs;
                this.activeTimer = {
                    kind: "ability",
                    deadlineAt,
                    seat: prompt.playerId,
                    durationMs,
                };
                armPhase(() => this.handleAbilityTimeout(), deadlineAt);
                break;
            }
            case "TRICK_RESOLVE": {
                if (this.trickPauseMs > 0) {
                    armTrick(() => this.handleResolveTimeout(), this.trickPauseMs);
                }
                break;
            }
            case "ROUND_SCORING": {
                const durationMs = this.timings.scoreMs * factor;
                const deadlineAt = anchor(`score:${state.round}`) + durationMs;
                this.activeTimer = { kind: "score", deadlineAt, seat: null, durationMs };
                armPhase(() => this.handleScoreTimeout(), deadlineAt);
                break;
            }
            default: {
                this.phaseKey = null;
                this.phaseStartedAt = null;
                break;
            }
        }
    }

    private computeTurnOverrun(state: GameState, userId: string): number | null {
        if (state.phase !== "TRICK_PLAY") return null;
        const enginePlayer = state.players.find((player) => player.id === userId);
        if (!enginePlayer || state.turnSeat !== enginePlayer.seat) return null;
        const key = `card:${state.version}:${enginePlayer.seat}`;
        if (this.phaseKey !== key || this.phaseStartedAt === null) return null;
        const baseDeadline =
            this.phaseStartedAt + this.timings.cardMs * SKULL_KING_TEMPO_FACTORS[this.tempo];
        return Math.max(0, this.now() - baseDeadline);
    }

    private handleBidTimeout(): void {
        const state = this.game;
        if (this.destroyed || !state || state.phase !== "BIDDING") return;
        const previousEventCount = state.events.length;
        let current = state;
        for (const enginePlayer of state.players) {
            if (enginePlayer.bidSubmitted) continue;
            const bid = chooseBid(current, enginePlayer.id);
            try {
                const next = applyAction(
                    current,
                    { type: "SUBMIT_BID", playerId: enginePlayer.id, bid },
                    this.rng,
                );
                if (next !== current) current = next;
            } catch (error) {
                logger.warn("[SkullKing] Mise automatique ignorée", {
                    roomId: this.id,
                    code: error instanceof SkullKingError ? error.code : "UNKNOWN",
                });
            }
        }
        if (current === state || current.phase === "BIDDING") {
            logger.warn("[SkullKing] Mise automatique incomplète", { roomId: this.id });
            this.retryTimers();
            return;
        }
        this.game = current;
        this.finalizeStateChange(previousEventCount);
    }

    private handleCardTimeout(): void {
        const state = this.game;
        if (this.destroyed || !state || state.phase !== "TRICK_PLAY" || state.turnSeat === null) {
            return;
        }
        const enginePlayer = state.players.find((player) => player.seat === state.turnSeat);
        if (!enginePlayer) return;
        const roomPlayer = this.players.find((player) => player.id === enginePlayer.id);
        if (!roomPlayer || this.isBotControlled(roomPlayer) || !roomPlayer.connected) {
            if (roomPlayer && !this.isBotControlled(roomPlayer) && !roomPlayer.connected) {
                this.scheduleTimers();
            }
            return;
        }
        const action = chooseSmallestLegalPlay(state, enginePlayer.id);
        if (!action) {
            logger.warn("[SkullKing] Aucune carte légale au timeout", { roomId: this.id });
            this.retryTimers();
            return;
        }
        const previousEventCount = state.events.length;
        // L'échéance inclut toute la réserve : un timeout la consomme intégralement.
        roomPlayer.reserveMs = 0;
        roomPlayer.consecutiveOmissions += 1;
        if (roomPlayer.consecutiveOmissions >= 2) {
            roomPlayer.absent = true;
            this.clearVotes();
            logger.info("[SkullKing] Joueur absent après deux oublis consécutifs", {
                roomId: this.id,
            });
        }
        try {
            const next = applyAction(state, action, this.rng);
            if (next === state) {
                logger.warn("[SkullKing] Carte automatique sans effet", { roomId: this.id });
                this.retryTimers();
                return;
            }
            this.game = next;
        } catch (error) {
            logger.warn("[SkullKing] Carte automatique ignorée", {
                roomId: this.id,
                code: error instanceof SkullKingError ? error.code : "UNKNOWN",
            });
            this.retryTimers();
            return;
        }
        this.finalizeStateChange(previousEventCount);
    }

    private handleBidRevealTimeout(): void {
        const state = this.game;
        if (this.destroyed || !state || state.phase !== "BID_REVEAL") return;
        if (state.config.scoringMode === "rascal" && state.config.cannonball) return;
        const previousEventCount = state.events.length;
        try {
            const next = applyAction(
                state,
                { type: "BEGIN_TRICKS", playerId: state.hostPlayerId },
                this.rng,
            );
            if (next === state || next.phase === "BID_REVEAL") {
                logger.warn("[SkullKing] Ouverture des plis après révélation sans effet", {
                    roomId: this.id,
                });
                this.phaseKey = null;
                this.phaseStartedAt = null;
                this.retryTimers();
                return;
            }
            this.game = next;
        } catch (error) {
            logger.warn("[SkullKing] Ouverture des plis après révélation ignorée", {
                roomId: this.id,
                code: error instanceof SkullKingError ? error.code : "UNKNOWN",
            });
            this.phaseKey = null;
            this.phaseStartedAt = null;
            this.retryTimers();
            return;
        }
        this.finalizeStateChange(previousEventCount);
    }

    private handleStanceTimeout(): void {
        const state = this.game;
        if (this.destroyed || !state || state.phase !== "BID_REVEAL") return;
        if (!(state.config.scoringMode === "rascal" && state.config.cannonball)) return;
        const previousEventCount = state.events.length;
        let current = state;
        for (const enginePlayer of state.players) {
            if (enginePlayer.stanceChosen) continue;
            try {
                const next = applyAction(
                    current,
                    { type: "CHOOSE_STANCE", playerId: enginePlayer.id, stance: "grapeshot" },
                    this.rng,
                );
                if (next !== current) current = next;
            } catch (error) {
                logger.warn("[SkullKing] Choix de stance automatique ignoré", {
                    roomId: this.id,
                    code: error instanceof SkullKingError ? error.code : "UNKNOWN",
                });
            }
        }
        if (current === state || current.phase === "BID_REVEAL") {
            logger.warn("[SkullKing] Choix de stance automatique incomplet", { roomId: this.id });
            this.retryTimers();
            return;
        }
        this.game = current;
        this.finalizeStateChange(previousEventCount);
    }

    private handleAbilityTimeout(): void {
        const state = this.game;
        if (this.destroyed || !state || state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
            return;
        }
        const enginePlayer = state.players.find(
            (player) => player.seat === state.pendingAbility!.playerId,
        );
        if (!enginePlayer) return;
        const roomPlayer = this.players.find((player) => player.id === enginePlayer.id);
        if (roomPlayer && (this.isBotControlled(roomPlayer) || !roomPlayer.connected)) return;
        const action = chooseTimeoutAbilityAction(state, enginePlayer.id, this.rng);
        if (!action) {
            logger.warn("[SkullKing] Aucun choix de pouvoir légal au timeout", { roomId: this.id });
            this.retryTimers();
            return;
        }
        const previousEventCount = state.events.length;
        try {
            const next = applyAction(state, action, this.rng);
            if (next === state) {
                logger.warn("[SkullKing] Pouvoir automatique sans effet", { roomId: this.id });
                this.retryTimers();
                return;
            }
            this.game = next;
        } catch (error) {
            logger.warn("[SkullKing] Pouvoir automatique ignoré", {
                roomId: this.id,
                code: error instanceof SkullKingError ? error.code : "UNKNOWN",
            });
            this.retryTimers();
            return;
        }
        this.finalizeStateChange(previousEventCount);
    }

    private handleScoreTimeout(): void {
        const state = this.game;
        if (this.destroyed || !state || state.phase !== "ROUND_SCORING") return;
        const actor =
            state.players.find((player) => player.id === state.hostPlayerId) ?? state.players[0];
        if (!actor) {
            this.retryTimers();
            return;
        }
        const previousEventCount = state.events.length;
        try {
            const next = applyAction(
                state,
                { type: "CONTINUE_ROUND", playerId: actor.id },
                this.rng,
            );
            if (next === state) {
                logger.warn("[SkullKing] Manche suivante automatique sans effet", {
                    roomId: this.id,
                });
                this.retryTimers();
                return;
            }
            this.game = next;
        } catch (error) {
            logger.warn("[SkullKing] Manche suivante automatique ignorée", {
                roomId: this.id,
                code: error instanceof SkullKingError ? error.code : "UNKNOWN",
            });
            this.retryTimers();
            return;
        }
        this.finalizeStateChange(previousEventCount);
    }

    private handleResolveTimeout(): void {
        const state = this.game;
        if (this.destroyed || !state || state.phase !== "TRICK_RESOLVE") return;
        const previousEventCount = state.events.length;
        try {
            const next = applyAction(
                state,
                { type: "RESOLVE_TRICK", playerId: state.hostPlayerId },
                this.rng,
            );
            if (next === state) {
                logger.warn("[SkullKing] Résolution automatique du pli sans effet", {
                    roomId: this.id,
                });
                this.retryTimers();
                return;
            }
            this.game = next;
        } catch (error) {
            logger.warn("[SkullKing] Résolution automatique du pli ignorée", {
                roomId: this.id,
                code: error instanceof SkullKingError ? error.code : "UNKNOWN",
            });
            this.retryTimers();
            return;
        }
        this.finalizeStateChange(previousEventCount);
    }

    private handleBotTimer(): void {
        const state = this.game;
        if (this.destroyed || !state) return;
        const actor = this.pickBotActor(state);
        if (!actor) {
            this.scheduleTimers();
            return;
        }
        const action = this.chooseActionForBot(state, actor);
        if (!action) {
            logger.warn("[SkullKing] Aucune action de bot générée", { roomId: this.id });
            this.scheduleTimers();
            return;
        }
        const previousEventCount = state.events.length;
        try {
            const next = applyAction(state, action, this.rng);
            if (next === state) {
                logger.warn("[SkullKing] Action de bot sans effet", { roomId: this.id });
                this.scheduleTimers();
                return;
            }
            this.game = next;
        } catch (error) {
            logger.warn("[SkullKing] Action de bot ignorée", {
                roomId: this.id,
                code: error instanceof SkullKingError ? error.code : "UNKNOWN",
            });
            this.scheduleTimers();
            return;
        }
        this.finalizeStateChange(previousEventCount);
    }

    /** Fail-safe : après un échec de timeout, réarme un cycle neuf sans boucler à 0 ms. */
    private retryTimers(): void {
        this.phaseKey = null;
        this.phaseStartedAt = null;
        this.scheduleTimers();
    }

    // ------------------------------------------------------------------
    // Internes : grâce de déconnexion
    // ------------------------------------------------------------------

    private armGraceTimer(userId: string): void {
        this.clearGraceTimer(userId);
        if (this.destroyed || !this.game) return;
        const timer = setTimeout(() => {
            this.graceTimers.delete(userId);
            this.handleGraceExpired(userId);
        }, this.disconnectGraceMs);
        timer.unref?.();
        this.graceTimers.set(userId, timer);
    }

    private clearGraceTimer(userId: string): void {
        const timer = this.graceTimers.get(userId);
        if (timer) {
            clearTimeout(timer);
            this.graceTimers.delete(userId);
        }
    }

    private clearGraceTimers(): void {
        for (const timer of this.graceTimers.values()) clearTimeout(timer);
        this.graceTimers.clear();
    }

    private handleGraceExpired(userId: string): void {
        if (this.destroyed || !this.game) return;
        const player = this.players.find((entry) => !entry.isBot && entry.id === userId);
        if (!player || player.connected || player.left) return;
        const stillAttached = Array.from(this.sockets.values()).some(
            (entry) => !entry.spectator && entry.userId === userId,
        );
        if (stillAttached) return;
        player.absent = true;
        player.consecutiveOmissions = 0;
        this.clearVotes();
        logger.info("[SkullKing] Joueur remplacé par un bot (grâce expirée)", {
            roomId: this.id,
        });
        this.finalizeStateChange(this.game.events.length);
    }

    // ------------------------------------------------------------------
    // Internes : émission
    // ------------------------------------------------------------------

    /** Événement public hors moteur (REMATCH_STARTED / GAME_ABORTED de fin de salon). */
    private emitEventToAll(event: GameEvent): void {
        for (const entry of this.sockets.values()) {
            entry.socket.emit("skullking:event", { event });
        }
    }

    private emitEvents(events: GameEvent[], state: GameState): void {
        if (events.length === 0) return;
        const stancesRevealed = state.players.every((player) => player.stanceChosen);
        const safeEvents = events.map((event): GameEvent => {
            if (!stancesRevealed && event.type === "STANCE_CHOSEN") {
                // Choix simultané secret : on n'expose pas la stance avant la révélation.
                const redacted: GameEvent = { ...event };
                delete redacted.stance;
                return redacted;
            }
            return event;
        });
        for (const entry of this.sockets.values()) {
            for (const event of safeEvents) {
                entry.socket.emit("skullking:event", { event });
            }
        }
    }

    private emitPrivateForEvents(events: GameEvent[], state: GameState): void {
        for (const event of events) {
            if (event.type === "PEEKED" && event.seat !== undefined) {
                const player = state.players.find((entry) => entry.seat === event.seat);
                if (!player || player.isBot) continue;
                const cards = [...(state.peeksBySeat[event.seat] ?? [])];
                this.emitPrivateToUser(player.id, { kind: "peek", cards });
            }
            if (event.type === "FORCED_CARD_SET" && event.targetSeat !== undefined) {
                const player = state.players.find((entry) => entry.seat === event.targetSeat);
                if (!player || player.isBot) continue;
                const cardId = state.forcedCards[event.targetSeat];
                if (cardId) this.emitPrivateToUser(player.id, { kind: "forced", cardId });
            }
        }
    }

    private emitPrivateToUser(userId: string, payload: SkullKingPrivatePayload): void {
        for (const entry of this.sockets.values()) {
            if (!entry.spectator && entry.userId === userId) {
                entry.socket.emit("skullking:private", payload);
            }
        }
    }

    private broadcastState(): void {
        for (const entry of this.sockets.values()) {
            this.emitStateTo(entry);
        }
    }

    private emitStateTo(entry: AttachedSocket): void {
        entry.socket.emit("skullking:state", this.buildStateMessage(entry.userId, entry.spectator));
    }

    public buildStateMessage(userId: string | null, spectator: boolean): SkullKingStateMessage {
        const state = this.game;
        const view = state ? viewFor(state, spectator ? null : userId) : null;
        const maxPlayers = this.getMaxPlayers();
        const players: SkullKingLobbyPlayerMessage[] = this.players.map((player) => ({
            id: player.id,
            name: player.name,
            avatar: player.avatar ?? null,
            isBot: player.isBot,
            botLevel: player.isBot ? (player.botLevel ?? "mousse") : null,
            ready: player.isBot || player.id === this.hostUserId ? true : player.ready,
            connected: player.isBot ? true : player.connected,
            isHost: player.id === this.hostUserId,
            absent: player.isBot ? false : player.absent,
            left: player.isBot ? false : player.left,
        }));
        const hostExists = this.players.some((player) => !player.isBot && player.id === this.hostUserId);
        const humansReady = this.players
            .filter((player) => !player.isBot && player.id !== this.hostUserId)
            .every((player) => player.ready && player.connected);
        const canStart =
            state === null &&
            hostExists &&
            this.players.length >= 2 &&
            this.players.length <= maxPlayers &&
            humansReady;
        const activeHumanIds =
            state?.phase === "GAME_END" ? new Set(this.activeHumanIds(state)) : null;
        let you: SkullKingStateMessage["lobby"]["you"] = null;
        if (spectator || !userId) {
            you = {
                userId: null,
                isHost: false,
                isSpectator: true,
                playerId: null,
                ready: false,
            };
        } else {
            const player = this.players.find((entry) => !entry.isBot && entry.id === userId);
            if (player) {
                you = {
                    userId,
                    isHost: userId === this.hostUserId,
                    isSpectator: false,
                    playerId: player.id,
                    ready: player.id === this.hostUserId ? true : player.ready,
                };
            }
        }
        return {
            roomId: this.id,
            status: state ? "IN_GAME" : "LOBBY",
            view,
            lobby: {
                hostUserId: this.hostUserId,
                players,
                spectators: this.countSpectators(),
                config: { ...this.config },
                tempo: this.tempo,
                maxPlayers,
                canStart,
                you,
            },
            timer: this.activeTimer ? { ...this.activeTimer } : null,
            scoreConfirmations:
                state?.phase === "ROUND_SCORING" ? Array.from(this.scoreConfirmations) : [],
            rematchVotes: activeHumanIds
                ? Array.from(this.rematchVotes).filter((id) => activeHumanIds.has(id))
                : [],
            abortVotes: activeHumanIds
                ? Array.from(this.abortVotes).filter((id) => activeHumanIds.has(id))
                : [],
            notice: this.notice ? { ...this.notice } : null,
            serverTime: this.now(),
        };
    }
}
