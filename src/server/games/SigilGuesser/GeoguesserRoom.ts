import { Server, Socket } from "socket.io";
import { db } from "@/lib/prisma";
import { WorldMapService } from "./WorldMapService";
import { logger } from "@/lib/logger";
import { sealRoundMapId } from "@/lib/geoguesser-round-token";
import { computeCumulativeAverage } from "@/lib/mini-games-ladder";
import {
    parseGuestActorId,
    sanitizePublicGuestPseudo,
} from "@/lib/public-guesser-guest";
import { publicGuesserRetentionCutoff } from "@/lib/public-guesser-ladder";

type GameState = "LOBBY" | "COUNTDOWN" | "IN_PROGRESS" | "RESULT" | "FINISHED";
type GameMode = "NORMAL" | "SPECIAL";
export type GeoguesserRoomScope = "guild" | "public";

/** Durées de vie courtes des salons publics (nettoyage par le manager). */
export const PUBLIC_ROOM_LOBBY_TTL_MS = 30 * 60 * 1000;
export const PUBLIC_ROOM_MAX_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_SPECTATORS = 8;

interface Player {
    id: string; // Socket ID
    userId: string;
    userName: string;
    userAvatar?: string;
    score: number;
    hasGuessed: boolean;
    isConnected: boolean;
    isSpectator: boolean;
    totalDistance: number;
    guessesCount: number;
    lastGuess?: {
        x: number;
        y: number;
        worldId?: number;
        mapId?: number;
        distance: number;
        score: number;
    } | null;
}

export class GeoguesserRoom {
    public id: string;
    public guildId: string;
    public readonly scope: GeoguesserRoomScope;
    private readonly createdAt: number = Date.now();
    private maxRounds: number = 5;
    private timePerRound: number = 30; // secondes
    private difficulty = "easy" as const;

    private state: GameState = "LOBBY";
    private players: Player[] = [];
    private hostId: string | null = null;
    private gameMode: GameMode = "NORMAL";

    private currentRound: number = 0;
    private targetMapIds: number[] = [];
    /** Jeton opaque servant la tuile HD du round courant (jamais le mapId en clair). */
    private currentMapToken: string | null = null;

    private roundTimer: NodeJS.Timeout | null = null;
    private endGameTimeout: NodeJS.Timeout | null = null;
    private timeLeft: number = 0;

    constructor(private io: Server, config: any) {
        this.id = String(config.id);
        this.scope = config?.scope === "public" ? "public" : "guild";
        // Un salon public n'a jamais de guildId (scope validé serveur).
        this.guildId = this.scope === "public" ? "" : String(config.guildId);
        if (config.maxRounds !== undefined) this.setMaxRounds(Number(config.maxRounds));
        if (config.timePerRound !== undefined) this.setTimePerRound(Number(config.timePerRound));
        if (config.gameMode === "NORMAL" || config.gameMode === "SPECIAL") this.setGameMode(config.gameMode);
    }

    public getScope(): GeoguesserRoomScope {
        return this.scope;
    }

    public getCreatedAt(): number {
        return this.createdAt;
    }

    /** Un salon public expire vite : 30 min en lobby, 2 h au grand maximum. */
    public isExpired(now: number = Date.now()): boolean {
        if (this.scope !== "public") return false;
        const age = now - this.createdAt;
        if (this.state === "LOBBY") return age > PUBLIC_ROOM_LOBBY_TTL_MS;
        return age > PUBLIC_ROOM_MAX_TTL_MS;
    }

    private emitToAll(event: string, data?: any) {
        if (data) this.io.to(this.id).emit(event, data);
        else this.io.to(this.id).emit(event);
    }

    private emitTo(socketId: string, event: string, data?: any) {
        this.io.to(socketId).emit(event, data);
    }

    public getEffectiveHostId(): string | null {
        // Trouve le joueur actif le plus ancien si l'hôte est déco
        const activePlayers = this.players.filter(p => p.isConnected && !p.isSpectator);
        if (activePlayers.length === 0) return null;

        const currentHost = activePlayers.find(p => p.userId === this.hostId);
        if (currentHost) return this.hostId;

        return activePlayers[0].userId;
    }

    public isHost(socketId: string) {
        const player = this.players.find(p => p.id === socketId);
        if (!player) return false;
        
        const effectiveHostId = this.getEffectiveHostId();
        return player.userId === effectiveHostId;
    }

    public getCurrentMapId() {
        if (this.currentRound > 0 && this.currentRound <= this.targetMapIds.length) {
            return this.targetMapIds[this.currentRound - 1];
        }
        return null;
    }

    /**
     * Monde de la carte cible du round courant. En mode SPECIAL, le monde est
     * volontairement révélé (comme en solo public) pour que le joueur n'ait pas
     * à chercher le bon monde : la carte elle-même (mapId/coordonnées) reste
     * scellée jusqu'à RESULT/FINISHED.
     */
    private resolveCurrentWorldId(): number | undefined {
        const mapId = this.getCurrentMapId();
        if (!mapId) return undefined;
        const worldId = WorldMapService.getInstance().getMap(mapId)?.worldMap;
        return typeof worldId === 'number' && Number.isSafeInteger(worldId) && worldId > 0
            ? worldId
            : undefined;
    }


    public setMaxRounds(rounds: number) {
        if (!Number.isInteger(rounds) || rounds < 1 || rounds > 20) return;
        this.maxRounds = rounds;
        this.syncState();
    }


    public setTimePerRound(time: number) {
        if (!Number.isInteger(time) || time < 10 || time > 120) return;
        this.timePerRound = time;
        this.syncState();
    }

    public setGameMode(mode: GameMode) {
        if (mode !== "NORMAL" && mode !== "SPECIAL") return;
        this.gameMode = mode;
        this.syncState();
    }

    public isEmpty() {
        const connectedCount = this.players.filter(p => p.isConnected).length;
        return connectedCount === 0;
    }

    public addPlayer(socket: Socket, playerObj: { userName: string, userId: string, userAvatar?: string, isSpectator?: boolean }): boolean {
        if (!playerObj.userId) {
            logger.error(`[GeoRoom:${this.id}] ❌ Tentative d'ajout de joueur sans userId !`, { socketId: socket.id });
            return false;
        }

        const existing = this.players.find(p => p.userId === playerObj.userId);

        if (existing) {
            logger.info(`[GeoRoom:${this.id}] 🔄 Reconnexion de ${playerObj.userName} (${playerObj.userId})`);
            existing.isConnected = true;
            existing.id = socket.id;
        } else {
            const activePlayers = this.players.filter(p => !p.isSpectator).length;
            if (!playerObj.isSpectator && activePlayers >= 8) {
                return false;
            }
            const spectators = this.players.filter(p => p.isSpectator).length;
            if (playerObj.isSpectator && spectators >= MAX_SPECTATORS) {
                return false;
            }

            const newPlayer: Player = {
                id: socket.id,
                userId: playerObj.userId,
                userName: playerObj.userName,
                userAvatar: playerObj.userAvatar,
                score: 0,
                hasGuessed: false,
                isConnected: true,
                isSpectator: !!(playerObj as any).isSpectator,
                totalDistance: 0,
                guessesCount: 0,
                lastGuess: null
            };
            this.players.push(newPlayer);
            if (!this.hostId && !newPlayer.isSpectator) this.hostId = playerObj.userId;
            
            // Notification join
            this.emitToAll("geoguesser:player:joined", { 
                userName: playerObj.userName, 
                userId: playerObj.userId,
                isSpectator: !!playerObj.isSpectator
            });
        }

        this.syncState();
        return true;
    }

    public handleLateJoin(socket: Socket) {
        this.syncState();
    }

    public async removePlayer(socketId: string) {
        const index = this.players.findIndex(p => p.id === socketId);
        if (index === -1) return;

        const player = this.players[index];
        const wasLobby = this.state === "LOBBY";
        logger.info(`[GeoRoom:${this.id}] ➖ Déconnexion de ${player.userName}`);

        this.emitToAll("geoguesser:player:left", {
            userName: player.userName,
            userId: player.userId
        });

        if (wasLobby) {
            this.players.splice(index, 1);
        } else {
            player.isConnected = false;
        }

        const previousHostId = this.hostId;
        if (this.hostId === player.userId) {
            const nextHost = this.players.find(p => p.isConnected && !p.isSpectator);
            this.hostId = nextHost ? nextHost.userId : null;
            logger.info(`[GeoRoom:${this.id}] 👑 Nouvel hôte: ${this.hostId}`);
        }

        // Salon de guilde : nettoie la ligne participante en LOBBY, transfère
        // l'hôte en base s'il reste un joueur, ou supprime la session vide.
        if (this.scope === "guild") {
            try {
                if (wasLobby) {
                    await db.geoguesserSessionPlayer.deleteMany({
                        where: { sessionId: this.id, userId: player.userId },
                    });
                }
                if (wasLobby && !this.hostId) {
                    await db.geoguesserSession.deleteMany({ where: { id: this.id } });
                } else if (previousHostId === player.userId && this.hostId) {
                    const nextHost = this.players.find(p => p.userId === this.hostId);
                    await db.geoguesserSession.updateMany({
                        where: { id: this.id, hostId: player.userId },
                        data: {
                            hostId: this.hostId,
                            hostName: nextHost?.userName || "Hôte",
                        },
                    });
                }
            } catch (e) {
                logger.error(`[GeoRoom:${this.id}] Nettoyage DB du départ échoué`, { error: e });
            }
        }

        if (this.state === "IN_PROGRESS") {
            // Check if the remaining players have all guessed, allowing the round to end early.
            this.checkRoundEndConditions();
        }

        this.syncState();
    }

    public syncState() {
        const revealed = this.state === "RESULT" || this.state === "FINISHED";
        // SECURITY: en mode SPECIAL (et seulement là), le MONDE de la carte cible est
        // exposé pendant la manche pour que le joueur n'ait pas à chercher le bon monde.
        // Le mapId, les coordonnées et le jeton restent scellés jusqu'à la révélation.
        const currentWorldId =
            this.gameMode === "SPECIAL" &&
            this.state !== "LOBBY" &&
            this.state !== "COUNTDOWN" &&
            this.currentRound > 0
                ? this.resolveCurrentWorldId()
                : undefined;
        const basePayload = {
            id: this.id,
            scope: this.scope,
            ...(this.scope === "guild" ? { guildId: this.guildId } : {}),
            state: this.state,
            hostId: this.getEffectiveHostId(), // Utiliser l'hôte effectif pour le sync
            currentRound: this.currentRound,
            maxRounds: this.maxRounds,
            difficulty: this.difficulty,
            timeLeft: this.timeLeft,
            timePerRound: this.timePerRound,
            // SECURITY: la carte cible n'est révélée qu'en RESULT/FINISHED.
            // En IN_PROGRESS, seule une URL opaque (jeton scellé) est exposée.
            currentMapId: revealed ? this.targetMapIds[this.currentRound - 1] : undefined,
            currentMapToken: this.state === "IN_PROGRESS" ? (this.currentMapToken ?? undefined) : undefined,
            ...(currentWorldId ? { currentWorldId } : {}),
            gameMode: this.gameMode
        };

        const participantsBase = this.players.map(p => ({
            userId: String(p.userId),
            userName: p.userName,
            userAvatar: p.userAvatar,
            score: p.score,
            hasGuessed: p.hasGuessed,
            isConnected: p.isConnected,
            isSpectator: p.isSpectator,
            // Hidden for everyone else in IN_PROGRESS
            lastGuess: (this.state === "RESULT" || this.state === "FINISHED") ? p.lastGuess : (p.hasGuessed ? { hidden: true } : null)
        }));

        this.players.forEach(p => {
            if (!p.isConnected) return;
            
            // Build tailored list for this specific player
            const tailoredParticipants = participantsBase.map(other => {
                const isMe = String(other.userId) === String(p.userId);
                
                // SECURITY: Hide scores of others during gameplay to prevent proximity leakage (knowing if they found the spot)
                // We only show scores during RESULT or FINISHED phases, or if it's the player's own score.
                const shouldHideScore = (this.state === "IN_PROGRESS" || this.state === "COUNTDOWN") && !isMe;

                return { 
                    ...other, 
                    score: shouldHideScore ? 0 : other.score,
                    // If it's the current player, show them their own guess data, otherwise keep it masked/hidden
                    lastGuess: isMe ? p.lastGuess : other.lastGuess 
                };
            });

            this.io.to(p.id).emit("geoguesser:state:sync", {
                ...basePayload,
                participants: tailoredParticipants,
                // Identité de jeu du destinataire (jamais un socket.id) pour l'UI hôte/soi-même.
                youUserId: String(p.userId)
            });
        });
    }

    public async startGame() {
        logger.info(`[GeoRoom:${this.id}] 🎬 Démarrage/Relance du jeu.`);
        
        // SECURITY: Server ALWAYS selects the maps to prevent client-side target manipulation
        this.targetMapIds = WorldMapService.getInstance().getRandomMaps(this.maxRounds, this.gameMode);
        if (this.targetMapIds.length === 0) {
            logger.warn(`[GeoRoom:${this.id}] Aucune carte disponible pour démarrer la partie`);
            this.emitToAll("geoguesser:error", {
                message: "Aucune carte disponible pour le moment.",
            });
            return;
        }

        this.clearEndGameTimeout();
        this.currentRound = 0;
        this.currentMapToken = null;
        this.players.forEach(p => {
            p.score = 0;
            p.lastGuess = null;
            p.hasGuessed = false;
            p.totalDistance = 0;
            p.guessesCount = 0;
        });

        // Update DB status only for guild rooms — un salon public n'écrit jamais
        // dans les tables de guilde.
        if (this.scope === "guild") {
            try {
                await db.geoguesserSession.updateMany({
                    where: { id: this.id },
                    data: { status: 'IN_PROGRESS', targetMapIds: this.targetMapIds }
                });
            } catch (e) {
                logger.error(`[GeoRoom:${this.id}] ❌ Erreur DB status START:`, { error: e });
            }
        }

        // START COUNTDOWN instead of round 1
        this.state = "COUNTDOWN";
        this.timeLeft = 3;
        this.syncState();

        this.startTimer(() => {
            logger.info(`[GeoRoom:${this.id}] 🚀 Countdown fini, lancement du Round 1`);
            this.startNextRound();
        });
    }

    public startNextRound() {
        this.currentRound++;
        logger.info(`[GeoRoom:${this.id}] 🚩 Round ${this.currentRound} démarré.`);
        if (this.currentRound > this.maxRounds || this.currentRound > this.targetMapIds.length) {
            this.endGame();
            return;
        }

        this.state = "IN_PROGRESS";
        this.players.forEach(p => {
            p.hasGuessed = false;
            p.lastGuess = null;
        });

        this.timeLeft = this.gameMode === 'SPECIAL' ? 10 : this.timePerRound;
        const targetMapId = this.targetMapIds[this.currentRound - 1];
        this.currentMapToken = null;
        if (targetMapId) {
            try {
                this.currentMapToken = sealRoundMapId(targetMapId, Math.max(60_000, this.timeLeft * 1000 + 60_000));
            } catch (e) {
                logger.error(`[GeoRoom:${this.id}] Jeton de tuile impossible`, { error: e });
            }
        }
        this.syncState();

        this.startTimer(() => {
            logger.warn(`[GeoRoom:${this.id}] 🕒 Timeout reached for round ${this.currentRound}`);
            this.handleRoundFinish();
        });
    }

    public triggerNextRound(socket: Socket) {
        if (this.isHost(socket.id) && !this.isSpectator(socket.id) && this.state === "RESULT") {
            this.startNextRound();
        }
    }

    public handleGuess(socket: Socket, data: { x: number, y: number, worldId?: number, mapId?: number }) {
        const player = this.players.find(p => p.id === socket.id);
        if (!player || player.isSpectator) {
            logger.error(`[GeoRoom:${this.id}] ❌ Tentative de guess par un joueur inconnu ou spectateur`, { socketId: socket.id });
            return;
        }

        if (player.hasGuessed) {
            logger.warn(`[GeoRoom:${this.id}] ⚠️ Guess ignoré : ${player.userName} a déjà joué ce round.`);
            return;
        }

        if (this.state !== "IN_PROGRESS") {
            logger.warn(`[GeoRoom:${this.id}] ⚠️ Guess ignoré : le round n'est pas en cours`, { state: this.state });
            return;
        }

        // --- SECURITY: RECALCULATE SCORE SERVER-SIDE ---
        const currentTargetId = this.targetMapIds[this.currentRound - 1];
        const guessX = Number(data.x);
        const guessY = Number(data.y);
        const guessWorldId = data.worldId ? Number(data.worldId) : 1;
        const { distance: calculatedDist, score: calculatedScore } = WorldMapService.getInstance().calculateScore(
            currentTargetId,
            guessX,
            guessY,
            guessWorldId,
        );

        // Le mapId client n'est accepté que s'il correspond réellement à la
        // carte cliquée (mêmes coordonnées et monde) : aucun spoof d'image.
        let verifiedMapId: number | undefined;
        if (data.mapId) {
            const candidate = WorldMapService.getInstance().getMap(Number(data.mapId));
            if (
                candidate
                && candidate.x === guessX
                && candidate.y === guessY
                && candidate.worldMap === guessWorldId
            ) {
                verifiedMapId = candidate.id;
            }
        }

        player.hasGuessed = true;
        player.score += calculatedScore;
        player.totalDistance = (player.totalDistance ?? 0) + calculatedDist;
        player.guessesCount = (player.guessesCount ?? 0) + 1;
        player.lastGuess = {
            x: guessX,
            y: guessY,
            worldId: data.worldId ? guessWorldId : undefined,
            mapId: verifiedMapId,
            score: calculatedScore,
            distance: calculatedDist
        };

        logger.info(`[GeoRoom:${this.id}] 🎯 Guess de ${player.userName}: ${calculatedScore} pts (reste ${this.timeLeft}s)`);

        this.syncState();
        this.checkRoundEndConditions();
    }

    private checkRoundEndConditions() {
        const activeGuessers = this.players.filter(p => p.isConnected && !p.isSpectator);
        const allGuessed = activeGuessers.every(p => p.hasGuessed);

        if (allGuessed && activeGuessers.length > 0) {
            logger.info(`[GeoRoom:${this.id}] ✅ Tous les joueurs ont joué.`);
            this.stopTimer();
            this.handleRoundFinish();
        }
    }

    private handleRoundFinish() {
        this.state = "RESULT";
        this.currentMapToken = null;
        this.timeLeft = 10;
        this.syncState();

        this.startTimer(() => {
            if (this.currentRound >= this.maxRounds) {
                this.endGame();
            } else {
                this.startNextRound();
            }
        });
    }

    private async endGame() {
        logger.info(`[GeoRoom:${this.id}] 🏆 Fin du jeu.`);
        this.state = "FINISHED";
        this.stopTimer();
        this.clearEndGameTimeout();
        this.currentMapToken = null;
        this.timeLeft = 0;

        if (this.scope === "public") {
            // Persistance avant l'annonce FINISHED : le classement public est à jour
            // quand le client rafraîchit le tableau à la fin de la partie.
            await this.persistPublicScores();
            this.syncState();
        } else {
            this.syncState();
            await this.persistGuildScores();
        }

        this.endGameTimeout = setTimeout(() => {
            this.endGameTimeout = null;
            if (this.state === "FINISHED") {
                this.state = "LOBBY";
                this.syncState();
            }
        }, 30000);
        this.endGameTimeout.unref?.();
    }

    /** Persistance guilde historique — jamais appelée pour un salon public. */
    private async persistGuildScores() {
        // Update DB status to FINISHED (use updateMany to avoid P2025 if session was already deleted)
        try {
            const updated = await db.geoguesserSession.updateMany({
                where: { id: this.id },
                data: { status: 'FINISHED' }
            });

            if (updated.count > 0) {
                // Update individual total scores in DB for final result (non-spectators only)
                for (const p of this.players.filter(p => !p.isSpectator && p.userId)) {
                    await db.geoguesserSessionPlayer.updateMany({
                        where: { sessionId: this.id, userId: p.userId },
                        data: { totalScore: p.score }
                    });
                }
                
                // --- UPDATE HALL OF FAME ---
                // Only count players that are not spectators.
                const validPlayers = this.players.filter(p => !p.isSpectator && p.userId);
                logger.info(`[GeoRoom:${this.id}] 🏆 Fin de partie. Joueurs valides pour le Hall of Fame: ${validPlayers.length} (Total: ${this.players.length})`);
                
                // Exclude solo games (must have > 1 valid players)
                if (validPlayers.length > 1) {
                    for (const p of validPlayers) {
                        try {
                            logger.info(`[GeoRoom:${this.id}] 💾 Persistance du score pour ${p.userName} (${p.userId}): ${p.score} pts`);
                            const gameAvgDistance =
                                (p.guessesCount ?? 0) > 0
                                    ? (p.totalDistance ?? 0) / p.guessesCount
                                    : (p.lastGuess?.distance || 0);

                            // 1. Sauvegarder le score de cette partie (Historique)
                            await db.geoguesserScore.create({
                                data: {
                                    guildId: this.guildId,
                                    userId: p.userId,
                                    userName: p.userName || "Inconnu",
                                    userAvatar: p.userAvatar,
                                    score: p.score,
                                    distance: gameAvgDistance
                                }
                            });

                            // 2. Mettre à jour le classement global (Hall of Fame)
                            const rank = await db.geoguesserRank.upsert({
                                where: {
                                    guildId_userId: { guildId: this.guildId, userId: p.userId }
                                },
                                create: {
                                    guildId: this.guildId,
                                    userId: p.userId,
                                    userName: p.userName || "Inconnu",
                                    userAvatar: p.userAvatar,
                                    bestScore: p.score,
                                    totalPoints: p.score,
                                    gamesPlayed: 1,
                                    avgDistance: gameAvgDistance
                                },
                                update: {
                                    totalPoints: { increment: p.score },
                                    gamesPlayed: { increment: 1 },
                                    userName: p.userName || "Inconnu",
                                    userAvatar: p.userAvatar,
                                }
                            });

                            // Moyenne cumulative des distances (et bestScore sans régression).
                            const nextAvgDistance = computeCumulativeAverage(
                                rank.avgDistance ?? 0,
                                Math.max(0, (rank.gamesPlayed ?? 1) - 1),
                                gameAvgDistance,
                            );
                            const rankPatch: { avgDistance: number; bestScore?: number } = {
                                avgDistance: nextAvgDistance,
                            };
                            if (p.score > rank.bestScore) {
                                rankPatch.bestScore = p.score;
                            }
                            await db.geoguesserRank.update({
                                where: { id: rank.id },
                                data: rankPatch
                            });
                        } catch (err) {
                            logger.error(`[GeoRoom:${this.id}] ❌ Erreur mise à jour Hall of Fame pour ${p.userName}:`, { error: err });
                        }
                    }
                } else {
                    logger.info(`[GeoRoom:${this.id}] ℹ️ Partie ignorée par le Hall of Fame (Mode Solo ou moins de 2 joueurs).`);
                }
            } else {
                logger.warn(`[GeoRoom:${this.id}] ⚠️ Session DB introuvable lors de endGame (déjà supprimée?). Scores non persistés.`);
            }
        } catch (e) {
            logger.error(`[GeoRoom:${this.id}] ❌ Erreur DB status END:`, { error: e });
        }
    }

    /**
     * Persistance du classement public séparé : uniquement les invités vérifiés
     * (`guest:<id>`), jamais de guilde, parties multi (≥ 2 joueurs) uniquement.
     * Purge opportuniste bornée des scores/rangs publics de plus de 90 jours.
     */
    private async persistPublicScores() {
        const validPlayers = this.players.filter(
            (p) => !p.isSpectator && parseGuestActorId(p.userId) !== null,
        );
        logger.info(`[GeoRoom:${this.id}] Fin de partie publique`, {
            players: validPlayers.length,
            scope: this.scope,
        });
        if (validPlayers.length <= 1) return;

        for (const p of validPlayers) {
            const guestId = parseGuestActorId(p.userId);
            if (!guestId) continue;
            const pseudo = sanitizePublicGuestPseudo(p.userName);
            const gameAvgDistance =
                (p.guessesCount ?? 0) > 0
                    ? (p.totalDistance ?? 0) / p.guessesCount
                    : (p.lastGuess?.distance || 0);
            try {
                await db.publicGuesserScore.create({
                    data: {
                        guestId,
                        pseudo,
                        score: p.score,
                        distance: gameAvgDistance,
                        gameMode: this.gameMode,
                    },
                });
                const rank = await db.publicGuesserRank.upsert({
                    where: { guestId },
                    create: {
                        guestId,
                        pseudo,
                        bestScore: p.score,
                        totalPoints: p.score,
                        gamesPlayed: 1,
                        avgDistance: gameAvgDistance,
                    },
                    update: {
                        pseudo,
                        totalPoints: { increment: p.score },
                        gamesPlayed: { increment: 1 },
                    },
                });
                const nextAvgDistance = computeCumulativeAverage(
                    rank.avgDistance ?? 0,
                    Math.max(0, (rank.gamesPlayed ?? 1) - 1),
                    gameAvgDistance,
                );
                const patch: { avgDistance: number; bestScore?: number } = {
                    avgDistance: nextAvgDistance,
                };
                if (p.score > rank.bestScore) patch.bestScore = p.score;
                await db.publicGuesserRank.update({
                    where: { id: rank.id },
                    data: patch,
                });
            } catch (err) {
                logger.error(`[GeoRoom:${this.id}] Erreur persistance score public`, { error: err });
            }
        }

        try {
            const cutoff = publicGuesserRetentionCutoff();
            await db.publicGuesserScore.deleteMany({
                where: { createdAt: { lt: cutoff } },
            });
            await db.publicGuesserRank.deleteMany({
                where: { updatedAt: { lt: cutoff } },
            });
        } catch (err) {
            logger.warn(`[GeoRoom:${this.id}] Purge des scores publics échouée`, { error: err });
        }
    }

    private startTimer(onTimeout: () => void) {
        this.stopTimer();
        this.roundTimer = setInterval(() => {
            this.timeLeft--;
            
            // CRITICAL: Must sync state every tick so clients see the countdown
            this.syncState();
            
            if (this.timeLeft <= 0) {
                logger.debug(`[GeoRoom:${this.id}] 🕒 Timer auto-timeout.`);
                this.stopTimer();
                onTimeout();
            }
        }, 1000);
        this.roundTimer.unref?.();
    }

    private stopTimer() {
        if (this.roundTimer) {
            clearInterval(this.roundTimer);
            this.roundTimer = null;
        }
    }

    private clearEndGameTimeout() {
        if (this.endGameTimeout) {
            clearTimeout(this.endGameTimeout);
            this.endGameTimeout = null;
        }
    }

    public async handlePlayerDisconnect(socketId: string, _reason: string) {
        await this.removePlayer(socketId);
    }

    public async destroy() {
        this.stopTimer();
        this.clearEndGameTimeout();
        logger.info(`[GeoRoom:${this.id}] 🔥 Salle détruite.`);
        if (this.scope !== "guild") return;
        try {
            // SECURITY: Delete session data instead of leaving finished records
            await db.geoguesserSession.deleteMany({
                where: { id: this.id }
            });
        } catch (e) {
            // Silently fail if already deleted
        }
    }

    public isSpectator(socketId: string) {
        return this.players.find(p => p.id === socketId)?.isSpectator || false;
    }

    public getState(): GameState {
        return this.state;
    }

    public getPublicInfo(roomId: string) {
        return {
            id: roomId,
            roomId,
            playerCount: this.players.filter(p => p.isConnected && !p.isSpectator).length,
            maxPlayers: 8,
            hostName: this.players.find(p => p.userId === this.hostId)?.userName || "Hôte",
            maxRounds: this.maxRounds,
            difficulty: this.difficulty,
            state: this.state,
            gameMode: this.gameMode
        };
    }
}
