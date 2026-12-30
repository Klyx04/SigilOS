/**
 * Le Roi des Crânes — salon autoritaire en mémoire (Socket.IO).
 *
 * Orchestre le moteur pur `src/lib/games/skull-king/**` : identité et guilde
 * fournies par `SkullKingManager`, aucune donnée secrète n'est jamais émise
 * (chaque socket reçoit `viewFor(state, userId)`, les spectateurs `viewFor(state, null)`).
 */

import { randomInt } from "node:crypto";
import type { Socket } from "socket.io";
import { logger } from "@/lib/logger";
import {
    applyAction,
    chooseCaptainAction,
    chooseMousseAction,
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
    SKULL_KING_ERROR_MESSAGES,
    type BotLevel,
    type SkullKingLobbyPlayerMessage,
    type SkullKingPrivatePayload,
    type SkullKingRoomSummary,
    type SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";

const BOT_NAMES: Record<BotLevel, string> = {
    mousse: "Mousse",
    capitaine: "Capitaine",
};

const CONFIG_KEYS = new Set([
    "includeAdvanced",
    "includeExtension",
    "scoringMode",
    "cannonball",
    "piratePowers",
]);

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
    if (merged.includeExtension && !merged.includeAdvanced) {
        throw new SkullKingRoomError(
            "INVALID_CONFIG",
            "L'Extension Pack exige les cartes avancées.",
        );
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
    return config.includeExtension ? 9 : 8;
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
    /** Délai simulé des bots (ms) ; 0 dans les tests. */
    botDelayMs?: number;
    now?: () => number;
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
}

interface AttachedSocket {
    socket: Socket;
    userId: string | null;
    spectator: boolean;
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
    private readonly botDelayMs: number;
    private readonly now: () => number;
    private readonly sockets = new Map<string, AttachedSocket>();
    private config: SkullKingConfig;
    private hostUserId: string;
    private players: RoomPlayer[] = [];
    private game: GameState | null = null;
    private botTimer: NodeJS.Timeout | null = null;
    private botCounter = 0;
    private destroyed = false;

    constructor(
        _io: unknown,
        options: SkullKingRoomOptions,
    ) {
        if (!options || typeof options !== "object") {
            throw new SkullKingRoomError("INVALID_CONFIG", "Salon invalide.");
        }
        this.id = options.id;
        this.guildId = options.guildId;
        this.rng = normalizeRng(options.rng ?? createCryptoRng());
        this.botDelayMs = Math.max(0, Math.trunc(options.botDelayMs ?? 420));
        this.now = options.now ?? (() => Date.now());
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
            this.sockets.set(socket.id, { socket, userId: null, spectator: true });
            this.broadcastState();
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
            };
            this.players.push(existing);
        } else {
            existing.connected = true;
            existing.name = identity.userName;
            if (identity.userAvatar !== undefined) existing.avatar = identity.userAvatar;
        }
        this.sockets.set(socket.id, { socket, userId: identity.userId, spectator: false });
        this.broadcastState();
    }

    /** Détache un socket (quitter / déconnexion) ; conserve le siège en partie. */
    public detachSocket(socketId: string): void {
        this.removeSocketEntry(socketId, true);
    }

    private removeSocketEntry(socketId: string, broadcast: boolean): void {
        const entry = this.sockets.get(socketId);
        if (!entry) return;
        this.sockets.delete(socketId);
        if (entry.spectator || !entry.userId) {
            if (broadcast) this.broadcastState();
            return;
        }
        const userId = entry.userId;
        const stillAttached = Array.from(this.sockets.values()).some(
            (other) => !other.spectator && other.userId === userId,
        );
        if (stillAttached) return;
        const player = this.players.find((candidate) => !candidate.isBot && candidate.id === userId);
        if (!player) {
            if (broadcast) this.broadcastState();
            return;
        }
        player.connected = false;
        if (this.game === null) {
            const index = this.players.indexOf(player);
            if (index >= 0) this.players.splice(index, 1);
        }
        if (this.hostUserId === userId) this.transferHost();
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
        if (entry) this.emitStateTo(entry);
    }

    public setReady(userId: string, ready: boolean): void {
        if (this.game !== null) {
            throw new SkullKingRoomError("ROOM_NOT_IN_LOBBY", "La partie a déjà commencé.");
        }
        const player = this.requireHumanPlayer(userId);
        player.ready = player.id === this.hostUserId ? true : ready;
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
        this.runAutoTransitions();
        const finalState = this.game;
        const allEvents = [...finalState.events];
        this.emitEvents(allEvents, finalState);
        this.emitPrivateForEvents(allEvents, finalState);
        this.broadcastState();
        this.scheduleBots();
    }

    public handleBid(userId: string, input: SkullKingBidInput): void {
        this.requireHumanPlayer(userId);
        this.requireGame();
        this.applyAndBroadcast({
            type: "SUBMIT_BID",
            playerId: userId,
            bid: input.value,
            ...this.metaOf(input),
        });
    }

    public handlePlayCard(userId: string, input: SkullKingPlayCardInput): void {
        this.requireHumanPlayer(userId);
        this.requireGame();
        const action: SkullKingAction & { type: "PLAY_CARD" } = {
            type: "PLAY_CARD",
            playerId: userId,
            cardId: input.cardId,
            ...this.metaOf(input),
        };
        if (input.tigress !== undefined) action.tigress = input.tigress;
        if (input.zeroFourteen !== undefined) action.zeroFourteen = input.zeroFourteen;
        if (input.wildSuit !== undefined) action.wildSuit = input.wildSuit;
        this.applyAndBroadcast(action);
    }

    public handleStance(userId: string, input: SkullKingStanceInput): void {
        this.requireHumanPlayer(userId);
        this.requireGame();
        this.applyAndBroadcast({
            type: "CHOOSE_STANCE",
            playerId: userId,
            stance: input.stance,
            ...this.metaOf(input),
        });
    }

    public handleAbility(userId: string, input: SkullKingAbilityInput): void {
        this.requireHumanPlayer(userId);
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

    public handleContinueRound(userId: string, metaInput: SkullKingActionMeta = {}): void {
        this.requireHumanPlayer(userId);
        this.requireGame();
        this.applyAndBroadcast({
            type: "CONTINUE_ROUND",
            playerId: userId,
            ...this.metaOf(metaInput),
        });
    }

    public rematch(userId: string): void {
        if (userId !== this.hostUserId) {
            throw new SkullKingRoomError("NOT_HOST", "Seul l'hôte peut relancer une partie.");
        }
        if (!this.game || this.game.phase !== "GAME_END") {
            throw new SkullKingRoomError("GAME_NOT_ENDED", "La partie n'est pas terminée.");
        }
        this.clearBotTimer();
        this.game = null;
        this.players = this.players.filter((player) => player.isBot || player.connected);
        for (const player of this.players) {
            if (player.isBot) {
                player.ready = true;
                player.connected = true;
            } else {
                player.ready = player.id === this.hostUserId;
            }
        }
        if (!this.players.some((player) => !player.isBot && player.id === this.hostUserId)) {
            this.transferHost();
        }
        this.broadcastState();
    }

    public destroy(): void {
        this.destroyed = true;
        this.clearBotTimer();
        this.game = null;
        this.sockets.clear();
        this.players = [];
    }

    private transferHost(): void {
        const next =
            this.players.find((player) => !player.isBot && player.connected) ??
            this.players.find((player) => !player.isBot);
        if (next) {
            this.hostUserId = next.id;
            next.ready = true;
        }
    }

    private requireHumanPlayer(userId: string): RoomPlayer {
        const player = this.players.find((candidate) => !candidate.isBot && candidate.id === userId);
        if (!player) {
            throw new SkullKingRoomError(
                "SPECTATOR_READONLY",
                SKULL_KING_ERROR_MESSAGES.SPECTATOR_READONLY,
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

    private applyAndBroadcast(action: SkullKingAction): GameEvent[] {
        const current = this.requireGame();
        const previousEventCount = current.events.length;
        const next = applyAction(current, action, this.rng);
        if (next === current) {
            // Idempotence : actionId déjà appliqué, aucun changement de version.
            return [];
        }
        this.game = next;
        this.runAutoTransitions();
        const finalState = this.game ?? next;
        const newEvents = finalState.events.slice(previousEventCount);
        this.emitEvents(newEvents, finalState);
        this.emitPrivateForEvents(newEvents, finalState);
        this.broadcastState();
        this.scheduleBots();
        return newEvents;
    }

    /** Transitions sans décision : début des plis et résolution automatique du pli. */
    private runAutoTransitions(): void {
        let guard = 0;
        while (this.game && guard < 16) {
            guard += 1;
            const state = this.game;
            if (
                state.phase === "BID_REVEAL" &&
                !(state.config.scoringMode === "rascal" && state.config.cannonball)
            ) {
                this.game = applyAction(
                    state,
                    { type: "BEGIN_TRICKS", playerId: state.hostPlayerId },
                    this.rng,
                );
                continue;
            }
            if (state.phase === "TRICK_RESOLVE") {
                this.game = applyAction(
                    state,
                    { type: "RESOLVE_TRICK", playerId: state.hostPlayerId },
                    this.rng,
                );
                continue;
            }
            break;
        }
    }

    private pickBotActor(state: GameState): RoomPlayer | null {
        if (state.phase === "BIDDING") {
            for (const player of state.players) {
                if (!player.isBot || player.bidSubmitted) continue;
                return this.players.find((entry) => entry.id === player.id) ?? null;
            }
            return null;
        }
        if (state.phase === "BID_REVEAL") {
            if (!(state.config.scoringMode === "rascal" && state.config.cannonball)) return null;
            for (const player of state.players) {
                if (!player.isBot || player.stanceChosen) continue;
                return this.players.find((entry) => entry.id === player.id) ?? null;
            }
            return null;
        }
        if (state.phase === "TRICK_PLAY") {
            if (state.turnSeat === null) return null;
            const current = state.players.find((player) => player.seat === state.turnSeat);
            if (!current || !current.isBot) return null;
            return this.players.find((entry) => entry.id === current.id) ?? null;
        }
        if (state.phase === "ABILITY_PENDING") {
            const prompt = state.pendingAbility;
            if (!prompt) return null;
            const current = state.players.find((player) => player.seat === prompt.playerId);
            if (!current || !current.isBot) return null;
            return this.players.find((entry) => entry.id === current.id) ?? null;
        }
        return null;
    }

    private scheduleBots(): void {
        this.clearBotTimer();
        if (this.destroyed || !this.game || this.botDelayMs < 0) return;
        const state = this.game;
        const bot = this.pickBotActor(state);
        if (!bot) return;
        const action =
            bot.botLevel === "capitaine"
                ? chooseCaptainAction(state, bot.id, this.rng)
                : chooseMousseAction(state, bot.id, this.rng);
        if (!action) return;
        this.botTimer = setTimeout(() => {
            this.botTimer = null;
            if (this.destroyed || !this.game) return;
            try {
                this.applyAndBroadcast(action);
            } catch (error) {
                logger.warn("[SkullKing] Action de bot ignorée", {
                    roomId: this.id,
                    code: error instanceof SkullKingError ? error.code : "UNKNOWN",
                });
            }
        }, this.botDelayMs);
        this.botTimer.unref?.();
    }

    private clearBotTimer(): void {
        if (this.botTimer) {
            clearTimeout(this.botTimer);
            this.botTimer = null;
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
                maxPlayers,
                canStart,
                you,
            },
            serverTime: this.now(),
        };
    }
}
