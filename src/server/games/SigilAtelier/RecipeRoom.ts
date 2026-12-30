/**
 * L'Atelier de Kerubim — salle de jeu en mémoire.
 *
 * Pas de tick serveur par seconde : chaque phase envoie un timestamp `endsAt`
 * (ou `phaseEndsAt`) et un unique `setTimeout` autoritaire termine la manche.
 * Les scores sont calculés côté serveur et masqués pendant la manche ; aucune
 * réponse n'est présente dans le payload tant que la révélation n'est pas là.
 */

import { randomUUID } from "node:crypto";
import { Server, Socket } from "socket.io";
import { logger } from "@/lib/logger";
import { loadAtelierCatalog } from "./atelier-catalog";
import { persistAtelierGameScores } from "./atelier-scores";
import {
    ATELIER_DEFAULTS,
    ATELIER_LIMITS,
    ATELIER_REVEAL_MS,
    buildAtelierPublicRound,
    buildAtelierReveal,
    computeAtelierScore,
    createAtelierRound,
    isRankedAtelierMatch,
    type AtelierCatalog,
    type AtelierPublicRound,
    type AtelierReveal,
    type AtelierRoundSecret,
} from "./atelier-logic";

export type AtelierRoomState = "LOBBY" | "PLAYING" | "ROUND_END" | "FINISHED";

export interface AtelierIdentity {
    userId: string;
    userName: string;
    userAvatar?: string;
}

interface AtelierPlayer {
    id: string; // socket id (jamais exposé)
    userId: string;
    userName: string;
    userAvatar?: string;
    score: number;
    isConnected: boolean;
    isReady: boolean;
    hasAnswered: boolean;
    lastAnswer: { optionIndex: number; correct: boolean; points: number } | null;
}

interface AtelierRoomConfig {
    maxRounds: number;
    timePerRound: number;
}

export interface AtelierRevealResult {
    userId: string;
    userName: string;
    optionIndex: number | null;
    correct: boolean;
    points: number;
}

export interface AtelierLeaderboardEntry {
    rank: number;
    userId: string;
    userName: string;
    userAvatar?: string;
    score: number;
}

interface AtelierRevealPayload extends AtelierReveal {
    results: AtelierRevealResult[];
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
    const number = Number(value);
    if (!Number.isInteger(number)) return fallback;
    return Math.min(max, Math.max(min, number));
}

export class RecipeRoom {
    public readonly id: string;
    public readonly guildId: string;
    private state: AtelierRoomState = "LOBBY";
    private players: AtelierPlayer[] = [];
    private hostUserId: string | null = null;
    private config: AtelierRoomConfig;

    private rounds: AtelierRoundSecret[] = [];
    private currentRound = 0;
    private totalRounds = 0;
    private currentSecret: AtelierRoundSecret | null = null;
    private currentPublicRound: AtelierPublicRound | null = null;
    private currentReveal: AtelierReveal | null = null;
    private roundEndsAt = 0;
    private roundDurationMs = ATELIER_DEFAULTS.timePerRound * 1000;
    private phaseEndsAt: number | null = null;
    private phaseTimeout: NodeJS.Timeout | null = null;
    private starting = false;
    /** Identifiant opaque de la partie en cours (idempotence de la persistance). */
    private currentGameId: string | null = null;

    constructor(private io: Server, config: { id: string; guildId: string; maxRounds?: number; timePerRound?: number }) {
        this.id = String(config.id);
        this.guildId = String(config.guildId);
        this.config = {
            maxRounds: clampInteger(
                config.maxRounds,
                ATELIER_LIMITS.minRounds,
                ATELIER_LIMITS.maxRounds,
                ATELIER_DEFAULTS.maxRounds,
            ),
            timePerRound: clampInteger(
                config.timePerRound,
                ATELIER_LIMITS.minTime,
                ATELIER_LIMITS.maxTime,
                ATELIER_DEFAULTS.timePerRound,
            ),
        };
    }

    public getGuildId(): string {
        return this.guildId;
    }

    public getState(): AtelierRoomState {
        return this.state;
    }

    public getPlayers(): readonly AtelierPlayer[] {
        return this.players;
    }

    public isEmpty(): boolean {
        return this.players.filter((player) => player.isConnected).length === 0;
    }

    public isHost(socketId: string): boolean {
        const player = this.players.find((entry) => entry.id === socketId);
        return Boolean(player && player.userId === this.getEffectiveHostUserId());
    }

    private getEffectiveHostUserId(): string | null {
        if (!this.hostUserId) return null;
        const host = this.players.find((player) => player.userId === this.hostUserId);
        if (host?.isConnected) return this.hostUserId;
        const next = this.players.find((player) => player.isConnected);
        return next ? next.userId : this.hostUserId;
    }

    private emitToAll(event: string, payload: unknown): void {
        this.io.to(this.id).emit(event, payload);
    }

    private emitError(socketId: string | null | undefined, message: string): void {
        if (socketId) {
            this.io.to(socketId).emit("atelier:error", { message });
        } else {
            this.emitToAll("atelier:error", { message });
        }
    }

    // ── Join / Leave ────────────────────────────────────────────────

    public addPlayer(socket: Socket, identity: AtelierIdentity): boolean {
        if (!identity.userId) return false;
        const existing = this.players.find((player) => player.userId === identity.userId);
        if (existing) {
            existing.id = socket.id;
            existing.isConnected = true;
            existing.userName = identity.userName;
            existing.userAvatar = identity.userAvatar;
            socket.join(this.id);
            this.syncState();
            return true;
        }

        if (this.state !== "LOBBY") {
            socket.emit("atelier:error", { message: "La partie est déjà en cours dans ce salon." });
            return false;
        }

        const activeCount = this.players.filter((player) => player.isConnected).length;
        if (activeCount >= ATELIER_LIMITS.maxPlayers) {
            socket.emit("atelier:error", {
                message: `Le salon est complet (${ATELIER_LIMITS.maxPlayers} joueurs max).`,
            });
            return false;
        }

        const player: AtelierPlayer = {
            id: socket.id,
            userId: identity.userId,
            userName: identity.userName,
            userAvatar: identity.userAvatar,
            score: 0,
            isConnected: true,
            isReady: false,
            hasAnswered: false,
            lastAnswer: null,
        };
        this.players.push(player);
        if (!this.hostUserId) {
            this.hostUserId = identity.userId;
            player.isReady = true; // l'hôte est prêt d'office
        }
        socket.join(this.id);
        this.syncState();
        return true;
    }

    public removePlayer(socketId: string): void {
        const index = this.players.findIndex((player) => player.id === socketId);
        if (index === -1) return;
        const player = this.players[index];

        if (this.state === "LOBBY") {
            this.players.splice(index, 1);
        } else {
            player.isConnected = false;
        }

        if (player.userId === this.hostUserId) {
            const nextHost = this.players.find((entry) => entry.isConnected);
            this.hostUserId = nextHost ? nextHost.userId : null;
            if (nextHost) nextHost.isReady = true;
        }

        if (this.state === "PLAYING" && this.currentSecret) {
            const connected = this.players.filter((entry) => entry.isConnected);
            if (connected.length > 0 && connected.every((entry) => entry.hasAnswered)) {
                this.finishRound();
                return;
            }
        }
        this.syncState();
    }

    public handleDisconnect(socketId: string): void {
        this.removePlayer(socketId);
    }

    // ── Lobby ───────────────────────────────────────────────────────

    public toggleReady(socketId: string): void {
        if (this.state !== "LOBBY") return;
        const player = this.players.find((entry) => entry.id === socketId);
        if (!player) return;
        if (player.userId === this.hostUserId) {
            player.isReady = true;
        } else {
            player.isReady = !player.isReady;
        }
        this.syncState();
    }

    public updateConfig(socketId: string, cfg: { maxRounds?: number; timePerRound?: number }): void {
        if (this.state !== "LOBBY" || !this.isHost(socketId)) return;
        if (cfg.maxRounds !== undefined) {
            this.config.maxRounds = clampInteger(
                cfg.maxRounds,
                ATELIER_LIMITS.minRounds,
                ATELIER_LIMITS.maxRounds,
                this.config.maxRounds,
            );
        }
        if (cfg.timePerRound !== undefined) {
            this.config.timePerRound = clampInteger(
                cfg.timePerRound,
                ATELIER_LIMITS.minTime,
                ATELIER_LIMITS.maxTime,
                this.config.timePerRound,
            );
        }
        this.syncState();
    }

    // ── Start / Rounds ──────────────────────────────────────────────

    public async startGame(requesterSocketId?: string): Promise<void> {
        if (requesterSocketId && !this.isHost(requesterSocketId)) {
            this.emitError(requesterSocketId, "Seul l'hôte peut lancer la partie.");
            return;
        }
        if (this.state !== "LOBBY" || this.starting) return;
        const participants = this.players.filter((player) => player.isConnected);
        if (participants.length === 0) {
            this.emitError(requesterSocketId, "Il faut au moins 1 joueur dans le salon.");
            return;
        }
        const hostUserId = this.getEffectiveHostUserId();
        const allReady = participants.every(
            (player) => player.userId === hostUserId || player.isReady,
        );
        if (!allReady) {
            this.emitError(requesterSocketId, "Tous les joueurs doivent être prêts !");
            return;
        }

        this.starting = true;
        try {
            const catalog = await loadAtelierCatalog();
            if (this.state !== "LOBBY") return;
            const rounds = this.buildRounds(catalog);
            if (rounds.length === 0) {
                this.emitError(
                    requesterSocketId,
                    "Catalogue de recettes indisponible pour le moment. Réessayez plus tard.",
                );
                return;
            }

            this.rounds = rounds;
            this.totalRounds = rounds.length;
            this.currentRound = 0;
            this.currentReveal = null;
            this.currentGameId = randomUUID();
            this.players.forEach((player) => {
                player.score = 0;
                player.hasAnswered = false;
                player.lastAnswer = null;
            });
            this.startRound();
        } catch (error) {
            logger.error(`[Atelier:${this.id}] Erreur au lancement de la partie`, {
                error: error instanceof Error ? error.message : String(error),
            });
            this.emitError(requesterSocketId, "Impossible de lancer la partie pour le moment.");
        } finally {
            this.starting = false;
        }
    }

    private buildRounds(catalog: AtelierCatalog): AtelierRoundSecret[] {
        const shuffled = [...catalog.recipes];
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        const rounds: AtelierRoundSecret[] = [];
        for (const recipe of shuffled) {
            if (rounds.length >= this.config.maxRounds) break;
            const round = createAtelierRound(recipe, catalog);
            if (round) rounds.push(round);
        }
        return rounds;
    }

    private startRound(): void {
        this.clearPhaseTimeout();
        const secret = this.rounds[this.currentRound];
        if (!secret) {
            this.endGame();
            return;
        }
        this.currentRound += 1;
        this.currentSecret = secret;
        this.state = "PLAYING";
        this.roundDurationMs = this.config.timePerRound * 1000;
        this.roundEndsAt = Date.now() + this.roundDurationMs;
        this.phaseEndsAt = this.roundEndsAt;
        this.currentPublicRound = buildAtelierPublicRound(secret, {
            round: this.currentRound,
            totalRounds: this.totalRounds,
            endsAt: this.roundEndsAt,
            durationMs: this.roundDurationMs,
        });
        this.currentReveal = null;
        this.players.forEach((player) => {
            player.hasAnswered = false;
            player.lastAnswer = null;
        });

        this.phaseTimeout = setTimeout(() => {
            this.finishRound();
        }, this.roundDurationMs);
        this.phaseTimeout.unref?.();
        this.syncState();
    }

    public handleAnswer(socketId: string, optionIndex: number, roundNumber: number): void {
        if (this.state !== "PLAYING" || !this.currentSecret) return;
        if (roundNumber !== this.currentRound) return;
        const player = this.players.find((entry) => entry.id === socketId && entry.isConnected);
        if (!player || player.hasAnswered) return;
        if (
            !Number.isInteger(optionIndex) ||
            optionIndex < 0 ||
            optionIndex >= ATELIER_LIMITS.optionCount
        ) {
            return;
        }

        const remainingMs = Math.max(
            0,
            Math.min(this.roundDurationMs, this.roundEndsAt - Date.now()),
        );
        const correct = optionIndex === this.currentSecret.correctIndex;
        const points = computeAtelierScore({
            correct,
            remainingMs,
            totalMs: this.roundDurationMs,
        });
        player.hasAnswered = true;
        player.lastAnswer = { optionIndex, correct, points };
        if (correct) player.score += points;

        const connected = this.players.filter((entry) => entry.isConnected);
        if (connected.length > 0 && connected.every((entry) => entry.hasAnswered)) {
            this.finishRound();
        } else {
            this.syncState();
        }
    }

    private finishRound(): void {
        if (this.state !== "PLAYING" || !this.currentSecret) return;
        this.clearPhaseTimeout();
        this.state = "ROUND_END";
        this.currentReveal = buildAtelierReveal(this.currentSecret, {
            round: this.currentRound,
            totalRounds: this.totalRounds,
        });
        this.phaseEndsAt = Date.now() + ATELIER_REVEAL_MS;
        this.phaseTimeout = setTimeout(() => {
            if (this.state !== "ROUND_END") return;
            if (this.currentRound >= this.totalRounds) {
                this.endGame();
            } else {
                this.startRound();
            }
        }, ATELIER_REVEAL_MS);
        this.phaseTimeout.unref?.();
        this.syncState();
    }

    private endGame(): void {
        if (this.state === "FINISHED") return;
        this.clearPhaseTimeout();
        this.state = "FINISHED";
        this.phaseEndsAt = null;
        this.currentReveal = null;
        const leaderboard = this.buildLeaderboard();
        const winner = leaderboard[0] ?? null;
        this.emitToAll("atelier:game:end", {
            winner: winner
                ? { userId: winner.userId, userName: winner.userName, score: winner.score }
                : null,
            leaderboard,
        });
        this.syncState();
        // Après les émissions : une panne DB ne doit jamais empêcher la fin de partie.
        this.persistRankedScores(leaderboard);
    }

    /**
     * Persiste le classement uniquement pour une partie classée (≥ 2 humains) et
     * une seule fois par partie (`currentGameId` + contrainte unique en base).
     */
    private persistRankedScores(leaderboard: AtelierLeaderboardEntry[]): void {
        const humanPlayers = this.players.filter((player) => Boolean(player.userId));
        if (!isRankedAtelierMatch(humanPlayers.length)) return;
        const gameId = this.currentGameId;
        if (!gameId) return;
        const players = leaderboard.map((entry) => ({
            userId: entry.userId,
            userName: entry.userName,
            userAvatar: entry.userAvatar ?? null,
            score: entry.score,
        }));
        void persistAtelierGameScores({
            guildId: this.guildId,
            gameId,
            players,
        }).catch((error) => {
            logger.error(`[Atelier:${this.id}] Persistance du classement échouée`, {
                error: error instanceof Error ? error.message : String(error),
            });
        });
    }

    public restart(requesterSocketId: string): void {
        if (!this.isHost(requesterSocketId)) {
            this.emitError(requesterSocketId, "Seul l'hôte peut relancer la partie.");
            return;
        }
        if (this.state === "PLAYING" || this.state === "ROUND_END") return;
        this.clearPhaseTimeout();
        this.state = "LOBBY";
        this.rounds = [];
        this.currentRound = 0;
        this.totalRounds = 0;
        this.currentSecret = null;
        this.currentPublicRound = null;
        this.currentReveal = null;
        this.phaseEndsAt = null;
        this.currentGameId = null;
        this.players = this.players.filter((player) => player.isConnected);
        this.players.forEach((player) => {
            player.score = 0;
            player.hasAnswered = false;
            player.lastAnswer = null;
            player.isReady = player.userId === this.hostUserId;
        });
        if (!this.hostUserId) {
            const next = this.players[0];
            if (next) {
                this.hostUserId = next.userId;
                next.isReady = true;
            }
        }
        this.syncState();
    }

    // ── Payloads ────────────────────────────────────────────────────

    private buildRevealPayload(): AtelierRevealPayload | null {
        if (!this.currentReveal) return null;
        return {
            ...this.currentReveal,
            results: this.players.map((player) => ({
                userId: player.userId,
                userName: player.userName,
                optionIndex: player.lastAnswer?.optionIndex ?? null,
                correct: player.lastAnswer?.correct ?? false,
                points: player.lastAnswer?.points ?? 0,
            })),
        };
    }

    private buildLeaderboard(): AtelierLeaderboardEntry[] {
        return [...this.players]
            .sort(
                (a, b) =>
                    b.score - a.score ||
                    a.userName.localeCompare(b.userName, "fr") ||
                    a.userId.localeCompare(b.userId),
            )
            .map((player, index) => ({
                rank: index + 1,
                userId: player.userId,
                userName: player.userName,
                userAvatar: player.userAvatar,
                score: player.score,
            }));
    }

    public syncState(): void {
        const scoresVisible = this.state !== "PLAYING";
        const payload = {
            roomId: this.id,
            state: this.state,
            hostUserId: this.getEffectiveHostUserId(),
            currentRound: this.currentRound,
            totalRounds: this.totalRounds || this.config.maxRounds,
            maxRounds: this.config.maxRounds,
            timePerRound: this.config.timePerRound,
            phaseEndsAt: this.phaseEndsAt,
            players: this.players
                .filter((player) => player.isConnected || this.state !== "LOBBY")
                .map((player) => ({
                    userId: player.userId,
                    userName: player.userName,
                    userAvatar: player.userAvatar,
                    isConnected: player.isConnected,
                    isReady: player.isReady,
                    hasAnswered: player.hasAnswered,
                    ...(scoresVisible ? { score: player.score } : {}),
                })),
            round: this.state === "PLAYING" ? this.currentPublicRound : null,
            reveal: this.state === "ROUND_END" ? this.buildRevealPayload() : null,
            leaderboard: this.state === "FINISHED" ? this.buildLeaderboard() : undefined,
        };
        this.emitToAll("atelier:sync", payload);
    }

    public getPublicInfo(roomId: string) {
        const host = this.players.find((player) => player.userId === this.getEffectiveHostUserId());
        return {
            roomId,
            playerCount: this.players.filter((player) => player.isConnected).length,
            maxPlayers: ATELIER_LIMITS.maxPlayers,
            hostName: host?.userName || "Hôte",
            state: this.state,
            maxRounds: this.config.maxRounds,
            timePerRound: this.config.timePerRound,
        };
    }

    public destroy(): void {
        this.clearPhaseTimeout();
    }

    private clearPhaseTimeout(): void {
        if (this.phaseTimeout) {
            clearTimeout(this.phaseTimeout);
            this.phaseTimeout = null;
        }
    }
}
