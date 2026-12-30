
import { Server, Socket } from "socket.io";
import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { BOMB_CONFIG_BOUNDS, type BombRoomConfig } from "@/lib/bomb-config";
import {
    ALWAYS_VALID,
    BombDictionary,
    RECENT_SYLLABLE_WINDOW,
    loadBombDictionaryFromFiles,
    normalizeBombWord,
    type SyllableDifficulty,
} from "./BombDictionary";
import {
    DEFAULT_SUDDEN_DEATH_EXCHANGES,
    computeBombScore,
    computeNextTurnTime,
    effectiveTurnTime,
    getBotSuccessRate,
    isRankedBombMatch,
    resolveSyllableDifficulty,
} from "./BombRules";

type GameState = "LOBBY" | "STARTING" | "PLAYING" | "GAME_END";

interface Player {
    id: string; // Socket ID
    userId?: string;
    userName: string;
    userAvatar?: string;
    lives: number;
    isConnected: boolean;
    isSpectator: boolean;
    wordsFound: number;
    score: number;
    combo: number;
    alphabet: string[];
    isReady: boolean;
    isBot: boolean;
}

type RoomConfig = BombRoomConfig;

export class SigilBombRoom {
    // ── Shared dictionary engine (static, chargé une seule fois) ──
    private static dictionary: BombDictionary | null = null;
    private static dictionaryLoaded = false;
    private static prewarmScheduled = false;
    private static readonly EMPTY_WORDS: readonly string[] = [];

    private id: string;
    private guildId: string;
    private state: GameState = "LOBBY";
    private players: Player[] = [];
    private hostId: string | null = null; // Current Socket ID of host
    private hostUserId: string | null = null; // Permanent User ID of host

    private config: RoomConfig = {
        startingLives: 3,
        turnTime: 12,
        dictionaryMode: "dofus",
        syllableDifficulty: "medium",
        minWordLength: 1,
        isSoloMode: false,
        minTurnDuration: 2,
        suddenDeathEnabled: true,
        suddenDeathExchanges: DEFAULT_SUDDEN_DEATH_EXCHANGES,
    };

    private currentTurnIndex = 0;
    private currentSyllable = "";
    private currentSyllableCategory: string | null = null;
    private currentSyllableDifficulty: SyllableDifficulty = "medium";
    private recentSyllables: string[] = [];
    private exchangesPlayed = 0;
    private timeLeft = 0;
    private tickInterval: NodeJS.Timeout | null = null;
    private botTimeout: NodeJS.Timeout | null = null;
    private botTimeouts: NodeJS.Timeout[] = [];
    private usedWordsInSession = new Set<string>();
    private lastFoundWords: { word: string; playerName: string; playerId: string; isBot?: boolean; points?: number }[] = [];
    private currentSyllablePartCount = 1;
    private currentSyllableHintParts: string[] = [];
    private suddenDeathExchanges = 0;
    private isSuddenDeath = false;
    private suddenDeathWarned = false;

    private clearBotTimeouts() {
        if (this.botTimeout) {
            clearTimeout(this.botTimeout);
            this.botTimeout = null;
        }
        this.botTimeouts.forEach(t => clearTimeout(t));
        this.botTimeouts = [];
    }

    constructor(private io: Server, config: { id: string; guildId: string }) {
        this.id = config.id;
        this.guildId = config.guildId;
        SigilBombRoom.ensureDictionaryLoaded();
    }

    public getGuildId(): string {
        return this.guildId;
    }

    public restartByHost(socketId: string) {
        if (this.hostId !== socketId) return;
        if (this.state !== "GAME_END") return;
        this.resetToLobby();
    }

    // ── Dictionary ────────────────────────────────────────────────
    // Chargement unique des JSON minifiés (Sets O(1) + catégories). Les index de
    // syllabes sont construits à la demande par mode (cf. BombDictionary), et le
    // mode Dofus par défaut est préchauffé en arrière-plan au démarrage du manager.
    private static ensureDictionaryLoaded(): boolean {
        if (SigilBombRoom.dictionaryLoaded) return SigilBombRoom.dictionary !== null;
        try {
            const dictionary = loadBombDictionaryFromFiles();
            SigilBombRoom.dictionary = dictionary;
            SigilBombRoom.dictionaryLoaded = true;
            logger.info(
                `[SigilBomb] Dictionaries loaded: Dofus(${dictionary.getWordCount("dofus")}), ` +
                `Mixed(${dictionary.getWordCount("fr")})`,
            );
            return true;
        } catch (e) {
            logger.error("[SigilBomb] Failed to load dictionaries:", e as any);
            return false;
        }
    }

    /**
     * Préchauffage non bloquant au démarrage du manager : le chargement disque puis
     * l'index Dofus (mode par défaut) sont planifiés dans des tours séparés, sans
     * retarder la création du premier salon. Les minuteurs sont `unref` pour ne
     * jamais retenir le processus.
     */
    public static prewarmDictionary(): void {
        if (SigilBombRoom.dictionaryLoaded || SigilBombRoom.prewarmScheduled) return;
        SigilBombRoom.prewarmScheduled = true;
        const loadTimer = setTimeout(() => {
            SigilBombRoom.prewarmScheduled = false;
            if (!SigilBombRoom.ensureDictionaryLoaded()) return;
            const indexTimer = setTimeout(() => {
                SigilBombRoom.dictionary?.prewarmIndex("dofus");
            }, 0);
            indexTimer.unref?.();
        }, 0);
        loadTimer.unref?.();
    }

    private getActiveDictionary(): readonly string[] {
        if (!SigilBombRoom.dictionary) return SigilBombRoom.EMPTY_WORDS;
        return SigilBombRoom.dictionary.getModeWords(this.config.dictionaryMode);
    }

    // ── Join / Leave ──────────────────────────────────────────────
    public join(socket: Socket, playerObj: any): boolean {
        const existing = this.players.find((p) => p.userId === playerObj.userId);
        if (existing) {
            // Reconnection — update socket id
            existing.id = socket.id;
            existing.isConnected = true;
            
            // CRITICAL FIX: If this user is the permanent host, update hostId to new socket
            if (existing.userId === this.hostUserId) {
                this.hostId = socket.id;
                logger.info(`[SigilBomb:${this.id}] Host ${existing.userName} reconnected with new socket.`);
            } else {
                logger.info(`[SigilBomb:${this.id}] ${existing.userName} reconnected.`);
            }
        } else {
            // Check capacity (8 participants max for circular UI logic)
            const participants = this.players.filter(p => !p.isSpectator).length;
            if (participants >= 8 && !playerObj.isSpectator) {
                socket.emit("bomb:word-error", { 
                    message: "La salle est complète (Maximum 8 joueurs)." 
                });
                return false;
            }

            const isSpectator = this.state !== "LOBBY" || !!playerObj.isSpectator;
            const newPlayer: Player = {
                id: socket.id,
                userId: playerObj.userId,
                userName: playerObj.userName,
                userAvatar: playerObj.userAvatar,
                lives: this.config.startingLives,
                isConnected: true,
                isSpectator,
                wordsFound: 0,
                score: 0,
                combo: 0,
                alphabet: [],
                isReady: false,
                isBot: false,
            };
            this.players.push(newPlayer);
            if (!this.hostUserId && !isSpectator) {
                this.hostId = socket.id;
                this.hostUserId = playerObj.userId;
                newPlayer.isReady = true; // host auto-ready
                logger.info(`[SigilBomb:${this.id}] Initial host assigned: ${newPlayer.userName} (${newPlayer.userId})`);
            }
        }

        socket.join(this.id);
        this.syncState();
        return true;
    }

    public leave(socketId: string) {
        const player = this.players.find((p) => p.id === socketId);
        if (player) {
            player.isConnected = false;
            if (this.state === "LOBBY") {
                this.players = this.players.filter((p) => p.id !== socketId);
            }
        }
        // Transfer host if current host socket leaves
        if (this.hostId === socketId) {
            // First try to find a player with the same userId (permanent host recovery)
            const permanentHost = this.players.find(p => p.userId === this.hostUserId && p.isConnected);
            if (permanentHost) {
                this.hostId = permanentHost.id;
                permanentHost.isReady = true;
            } else {
                // Otherwise find the next human player
                const next = this.players.find((p) => p.isConnected && !p.isSpectator && !p.isBot);
                if (next) {
                    this.hostId = next.id;
                    this.hostUserId = next.userId || null;
                    next.isReady = true;
                } else {
                    this.hostId = null;
                    this.hostUserId = null;
                }
            }
        }
        
        // If we are playing, check if enough players remain
        if (this.state === "PLAYING" || this.state === "STARTING") {
            const participants = this.players.filter((p) => !p.isSpectator);
            const connectedSurvivors = participants.filter((p) => p.lives > 0 && p.isConnected);
            
            // If it's a multiplayer game and 1 or 0 connected survivors remain
            if (participants.length > 1 && connectedSurvivors.length <= 1) {
                logger.info(`[SigilBomb:${this.id}] Game Ending due to disconnect. Survivors: ${connectedSurvivors.length}`);
                this.endGame();
                return; // endGame handles syncState
            }
            
            // If it was their turn, we need to skip them immediately so the timer doesn't stall
            if (this.state === "PLAYING" && this.currentTurnIndex >= 0) {
                const current = this.players[this.currentTurnIndex];
                if (current && current.id === socketId) {
                    this.stopTimer();
                    this.nextTurn();
                    return; // nextTurn handles syncState
                }
            }
        }

        this.syncState();
    }

    // ── Config & Ready ────────────────────────────────────────────
    public toggleReady(socketId: string) {
        const player = this.players.find((p) => p.id === socketId);
        if (player && this.state === "LOBBY" && !player.isSpectator) {
            // Host is always ready
            if (player.id === this.hostId) { player.isReady = true; }
            else { player.isReady = !player.isReady; }
            this.syncState();
        }
    }

    private sanitizeConfigUpdate(cfg: Partial<RoomConfig>): Partial<RoomConfig> {
        const out: Partial<RoomConfig> = {};
        if (typeof cfg.startingLives === "number" && Number.isInteger(cfg.startingLives)) {
            out.startingLives = Math.min(BOMB_CONFIG_BOUNDS.startingLives.max, Math.max(BOMB_CONFIG_BOUNDS.startingLives.min, cfg.startingLives));
        }
        if (typeof cfg.turnTime === "number" && Number.isInteger(cfg.turnTime)) {
            out.turnTime = Math.min(BOMB_CONFIG_BOUNDS.turnTime.max, Math.max(BOMB_CONFIG_BOUNDS.turnTime.min, cfg.turnTime));
        }
        if (cfg.dictionaryMode === "dofus" || cfg.dictionaryMode === "mixed" || cfg.dictionaryMode === "fr") {
            out.dictionaryMode = cfg.dictionaryMode;
        }
        if (cfg.syllableDifficulty === "easy" || cfg.syllableDifficulty === "medium" || cfg.syllableDifficulty === "hard") {
            out.syllableDifficulty = cfg.syllableDifficulty;
        }
        if (typeof cfg.minWordLength === "number" && Number.isInteger(cfg.minWordLength)) {
            out.minWordLength = Math.min(BOMB_CONFIG_BOUNDS.minWordLength.max, Math.max(BOMB_CONFIG_BOUNDS.minWordLength.min, cfg.minWordLength));
        }
        if (typeof cfg.isSoloMode === "boolean") out.isSoloMode = cfg.isSoloMode;
        if (typeof cfg.minTurnDuration === "number" && Number.isInteger(cfg.minTurnDuration)) {
            out.minTurnDuration = Math.min(BOMB_CONFIG_BOUNDS.minTurnDuration.max, Math.max(BOMB_CONFIG_BOUNDS.minTurnDuration.min, cfg.minTurnDuration));
        }
        if (typeof cfg.suddenDeathEnabled === "boolean") out.suddenDeathEnabled = cfg.suddenDeathEnabled;
        if (typeof cfg.suddenDeathExchanges === "number" && Number.isInteger(cfg.suddenDeathExchanges)) {
            out.suddenDeathExchanges = Math.min(BOMB_CONFIG_BOUNDS.suddenDeathExchanges.max, Math.max(BOMB_CONFIG_BOUNDS.suddenDeathExchanges.min, cfg.suddenDeathExchanges));
        }
        return out;
    }

    public updateConfig(socketId: string, cfg: Partial<RoomConfig>) {
        if (this.hostId !== socketId) return;
        // Les réglages ne s'appliquent qu'au salon : jamais en pleine manche
        // (ajout/retrait de bot, changement de dictionnaire ou de mèche).
        if (this.state !== "LOBBY") return;
        this.config = { ...this.config, ...this.sanitizeConfigUpdate(cfg) };

        // Handle bot
        if (this.config.isSoloMode) {
            if (!this.players.some((p) => p.isBot)) {
                this.players.push({
                    id: "bot-" + Math.random().toString(36).substring(2, 7),
                    userId: "bot",
                    userName: "Robot Crâ-Mée",
                    userAvatar: "/assets/dofus/classes/9.png",
                    lives: this.config.startingLives,
                    isConnected: true,
                    isSpectator: false,
                    wordsFound: 0,
                    score: 0,
                    combo: 0,
                    alphabet: [],
                    isReady: true,
                    isBot: true,
                });
            }
        } else {
            this.players = this.players.filter((p) => !p.isBot);
        }

        // Reset lives on config change (lobby only)
        if (this.state === "LOBBY") {
            this.players.forEach((p) => { p.lives = this.config.startingLives; });
        }
        this.syncState();

        // Auto-start in solo mode is now disabled to allow users to change settings in the lobby first.
        // The host must manually click "Lancer l'Épreuve".
    }

    // ── Start Game ────────────────────────────────────────────────
    public startGame(socketId: string) {
        if (this.hostId !== socketId) return;
        if (this.state !== "LOBBY") return;
        const participants = this.players.filter((p) => !p.isSpectator);
        const humanCount = participants.filter((p) => !p.isBot).length;

        // Block launch in solo mode if attempted without bot or less than 2 humans
        if (humanCount < 2 && !this.config.isSoloMode) {
            this.io.to(socketId).emit("bomb:word-error", {
                message: "Il faut au moins 2 joueurs (ou activer le mode Solo) !",
            });
            return;
        }

        const allReady = participants.every((p) => p.isReady || p.isBot);
        if (!allReady || participants.length === 0) {
            this.io.to(socketId).emit("bomb:word-error", {
                message: "Tous les joueurs doivent être prêts !",
            });
            return;
        }

        this.state = "STARTING";
        this.usedWordsInSession.clear();
        this.recentSyllables = [];
        this.exchangesPlayed = 0;
        this.currentSyllableDifficulty = this.config.syllableDifficulty;
        participants.forEach((p) => {
            p.lives = this.config.startingLives;
            p.wordsFound = 0;
            p.score = 0;
            p.combo = 0;
            p.alphabet = [];
        });
        this.lastFoundWords = [];
        this.suddenDeathExchanges = 0;
        this.isSuddenDeath = false;
        this.suddenDeathWarned = false;

        // Pre-game countdown (3s)
        this.timeLeft = 3;
        this.syncState();
        // Son + affichage synchronisés : tick sonore dès le « 3 » (sinon 3 était muet
        // et le son était décalé sur 2 et 1 → désynchronisation ressentie).
        this.io.to(this.id).emit("bomb:tick", { timeLeft: 3 });

        this.stopTimer();
        this.tickInterval = setInterval(() => {
            this.timeLeft--;
            if (this.timeLeft <= 0) {
                this.stopTimer();
                this.state = "PLAYING";
                this.currentTurnIndex = this.players.findIndex((p) => !p.isSpectator && p.lives > 0);
                this.startNewTurn();
            } else {
                this.io.to(this.id).emit("bomb:tick", { timeLeft: this.timeLeft });
            }
        }, 1000);
        this.tickInterval.unref?.();
    }

    // ── Turn Logic ────────────────────────────────────────────────
    /**
     * @param carryOver true après un mot validé : la bombe se transmet avec le
     * temps restant (borné par `minTurnDuration` et le temps max effectif).
     * false après une explosion / le début de partie : nouvelle mèche pleine.
     */
    private startNewTurn(carryOver = false) {
        if (this.state !== "PLAYING") return;

        const { syllable, partCount, hintParts } = this.generateSyllableWithMetadata();
        this.currentSyllable = syllable;
        this.currentSyllablePartCount = partCount;
        this.currentSyllableHintParts = hintParts;

        const maxTurnTime = effectiveTurnTime(this.config.turnTime, this.isSuddenDeath);
        if (carryOver) {
            this.timeLeft = computeNextTurnTime({
                remainingTime: this.timeLeft,
                turnTime: this.config.turnTime,
                minTurnDuration: this.config.minTurnDuration,
                suddenDeath: this.isSuddenDeath,
            });
        } else {
            this.timeLeft = maxTurnTime;
        }

        // Clean typing for everyone on new turn
        this.io.to(this.id).emit("bomb:typing-reset");

        // 1. Start Clock (This cleans up previous intervals/timeouts)
        this.startTimer();

        // 2. Sync
        this.syncState();

        // 3. Bot logic (MUST BE AFTER startTimer to avoid immediate clearing)
        const currentPlayer = this.players[this.currentTurnIndex];
        if (currentPlayer?.isBot && currentPlayer.isConnected) {
            const maxDelay = Math.max(700, this.timeLeft * 220);
            const delay = Math.min(1500 + Math.random() * 2500, maxDelay);
            if (this.botTimeout) clearTimeout(this.botTimeout);
            this.botTimeout = setTimeout(() => this.handleBotTurn(), delay);
            this.botTimeout.unref?.();
        }
    }

    public handleTyping(socketId: string, text: string) {
        if (this.state !== "PLAYING") return;
        if (typeof text !== "string") return;
        const player = this.players.find(p => p.id === socketId);
        if (!player || player.isSpectator || player.lives <= 0) return;
        // Seul le porteur de la bombe peut diffuser sa frappe.
        const current = this.players[this.currentTurnIndex];
        if (!current || current.id !== socketId) return;

        // Broadcast typing to everyone else
        this.io.to(this.id).emit("bomb:typing-update", {
            playerId: socketId,
            text: text.replace(/[\r\n]+/g, " ").substring(0, 30)
        });
    }

    private handleBotTurn() {
        if (this.state !== "PLAYING") return;
        const current = this.players[this.currentTurnIndex];
        if (!current?.isBot) return;

        const syllable = normalizeBombWord(this.currentSyllable);
        const engine = SigilBombRoom.dictionary;
        if (!engine) return;

        // 1. Candidats issus de l'index borné (plus de scan des 373k mots ni de Set par tour)
        const candidatePool = engine.getBotCandidates({
            mode: this.config.dictionaryMode,
            syllable,
            minWordLength: this.config.minWordLength,
            usedWords: this.usedWordsInSession,
        });

        // 2. Probabilité de réussite cohérente avec la difficulté courante de la manche
        const successRate = getBotSuccessRate(this.currentSyllableDifficulty);
        const willSucceed = candidatePool.length > 0 && Math.random() < successRate;

        if (willSucceed) {
            // Préférer les mots du Lore Dofus ou les mots courants de taille idéale (5-9 lettres)
            const dofusCandidates = candidatePool.filter(w => engine.isDofusWord(w));
            
            let selectedWord: string;
            if (dofusCandidates.length > 0 && Math.random() < 0.65) {
                // 65% de chance de sortir un mot typique Dofus si dispo
                selectedWord = dofusCandidates[Math.floor(Math.random() * dofusCandidates.length)];
            } else {
                // Sinon un mot courant de taille agréable
                const topSlice = candidatePool.slice(0, Math.min(25, candidatePool.length));
                selectedWord = topSlice[Math.floor(Math.random() * topSlice.length)];
            }

            const parts = engine.getDeconstruction(selectedWord);
            const wordToType = (parts && parts.length > 1) ? parts.join(" ") : selectedWord;

            // Simulation de frappe progressive lettre par lettre
            let currentText = "";
            const charSpeed = 80 + Math.floor(Math.random() * 60); // 80-140ms par lettre

            for (let i = 0; i < wordToType.length; i++) {
                const typingTimeout = setTimeout(() => {
                    if (this.state !== "PLAYING" || this.players[this.currentTurnIndex]?.id !== current.id) return;
                    currentText += wordToType[i];
                    this.handleTyping(current.id, currentText);
                }, (i + 1) * charSpeed);
                typingTimeout.unref?.();
                this.botTimeouts.push(typingTimeout);
            }

            // Soumission finale après une petite pause de validation
            const submitDelay = (wordToType.length + 1) * charSpeed + 200 + Math.floor(Math.random() * 200);
            const submitTimeout = setTimeout(() => {
                if (this.state !== "PLAYING" || this.players[this.currentTurnIndex]?.id !== current.id) return;
                this.submitWord(current.id, wordToType);
            }, submitDelay);
            submitTimeout.unref?.();
            this.botTimeouts.push(submitTimeout);
        } else {
            // Le bot hésite, tape un début puis n'arrive pas à finir à temps (explosion)
            if (candidatePool.length > 0 && Math.random() < 0.6) {
                const partial = candidatePool[0].substring(0, Math.max(1, Math.floor(candidatePool[0].length / 2)));
                let currentText = "";
                for (let i = 0; i < partial.length; i++) {
                    const timeout = setTimeout(() => {
                        if (this.state !== "PLAYING" || this.players[this.currentTurnIndex]?.id !== current.id) return;
                        currentText += partial[i];
                        this.handleTyping(current.id, currentText);
                    }, (i + 1) * 120);
                    timeout.unref?.();
                    this.botTimeouts.push(timeout);
                }
            }
        }
    }

    private generateSyllableWithMetadata(): { syllable: string; partCount: number; hintParts: string[] } {
        const activeWords = this.getActiveDictionary();
        const engine = SigilBombRoom.dictionary;
        this.currentSyllableCategory = null;

        if (!SigilBombRoom.dictionaryLoaded || !engine || activeWords.length === 0) {
            return { syllable: "RA", partCount: 1, hintParts: [] };
        }

        const difficulty = resolveSyllableDifficulty(
            this.config.syllableDifficulty,
            this.exchangesPlayed,
        );
        this.currentSyllableDifficulty = difficulty;

        const pick = engine.pickSyllable({
            mode: this.config.dictionaryMode,
            difficulty,
            minWordLength: this.config.minWordLength,
            recentSyllables: this.recentSyllables,
        });
        if (!pick) {
            return { syllable: "RA", partCount: 1, hintParts: [] };
        }

        this.recentSyllables.push(pick.syllable);
        if (this.recentSyllables.length > RECENT_SYLLABLE_WINDOW) {
            this.recentSyllables = this.recentSyllables.slice(-RECENT_SYLLABLE_WINDOW);
        }
        this.currentSyllableCategory = pick.category;
        if (!this.currentSyllableCategory && this.config.dictionaryMode === "dofus") {
            this.currentSyllableCategory = "Lore Dofus";
        }

        // Metadata dérivées du mot candidat choisi pour la syllabe
        const parts = engine.getDeconstruction(pick.word);
        const partCount = parts ? parts.length : 1;
        const hintParts = engine.getHintParts(pick.word);

        return { syllable: pick.syllable, partCount, hintParts };
    }

    // ── Timer ─────────────────────────────────────────────────────
    private startTimer() {
        this.stopTimer();
        this.tickInterval = setInterval(() => {
            this.timeLeft--;
            // Emit a lightweight tick (not full sync) so the client timer updates every second
            this.io.to(this.id).emit("bomb:tick", { timeLeft: this.timeLeft });
            if (this.timeLeft <= 0) this.handleExplosion();
        }, 1000);
        this.tickInterval.unref?.();
    }

    private stopTimer() {
        if (this.tickInterval) { clearInterval(this.tickInterval); this.tickInterval = null; }
        this.clearBotTimeouts();
    }

    // ── Explosion ─────────────────────────────────────────────────
    private handleExplosion() {
        this.stopTimer();
        const current = this.players[this.currentTurnIndex];
        const syllable = normalizeBombWord(this.currentSyllable);
        const engine = SigilBombRoom.dictionary;

        // Find a valid hint word that wasn't used yet (index borné, sans scan)
        let hintWord = engine
            ? engine.findHintWord(
                this.config.dictionaryMode,
                syllable,
                this.usedWordsInSession,
                this.config.minWordLength,
            )
            : null;

        // Decouple hint word if compound
        if (hintWord && engine) {
            const parts = engine.getDeconstruction(hintWord);
            if (parts) {
                hintWord = parts.join(" ");
            }
        }

        if (current && !current.isSpectator && current.lives > 0) {
            current.lives--;
            current.combo = 0;
            this.io.to(this.id).emit("bomb:explosion", {
                playerId: current.id,
                playerName: current.userName,
                lives: current.lives,
                syllable: this.currentSyllable,
                hintWord, // Word they could have said
            });
        }
        this.exchangesPlayed++;

        const participants = this.players.filter((p) => !p.isSpectator);
        const survivors = participants.filter((p) => p.lives > 0);

        // Win Condition: 
        // 1. More than one player started, but only 1 (or 0) remains.
        // 2. Or no one remains.
        const shouldEnd = (participants.length > 1 && survivors.length <= 1) || (survivors.length === 0);

        if (shouldEnd) {
            logger.info(`[SigilBomb:${this.id}] Ending game (Survivors: ${survivors.length})`);
            this.endGame();
        } else {
            // Explosion = nouveau souffle : la mèche repart à plein pour le suivant.
            this.nextTurn(false);
        }
    }

    private nextTurn(carryOver = false) {
        let idx = (this.currentTurnIndex + 1) % this.players.length;
        for (let i = 0; i < this.players.length; i++) {
            const p = this.players[idx];
            if (p && !p.isSpectator && p.lives > 0 && p.isConnected) {
                this.currentTurnIndex = idx;
                this.startNewTurn(carryOver);
                return;
            }
            idx = (idx + 1) % this.players.length;
        }
        this.endGame();
    }

    // ── Submit Word ───────────────────────────────────────────────
    public submitWord(socketId: string, word: string) {
        if (this.state !== "PLAYING") return;
        const current = this.players[this.currentTurnIndex];
        if (!current || current.id !== socketId || current.lives <= 0) return;

        // Normalize and remove internal spaces for dictionary check
        const normalizedWord = normalizeBombWord(word);
        const glueWord = normalizedWord.replace(/\s+/g, "");
        const normalizedSyllable = normalizeBombWord(this.currentSyllable);

        // 1. Must contain syllable
        if (!normalizedWord.includes(normalizedSyllable)) {
            this.io.to(socketId).emit("bomb:word-error", {
                message: `Le mot doit contenir "${this.currentSyllable}" !`,
            });
            return;
        }

        // 2. Must not have been used already
        if (this.usedWordsInSession.has(glueWord)) {
            this.io.to(socketId).emit("bomb:word-error", { message: "Déjà utilisé !" });
            return;
        }

        // 3. Minimum length (config bornée 1..12)
        if (glueWord.length < this.config.minWordLength) {
            this.io.to(socketId).emit("bomb:word-error", {
                message: `Le mot doit contenir au moins ${this.config.minWordLength} lettres !`,
            });
            return;
        }

        // 4. Must be in dictionary or whitelist (Set O(1) + ALWAYS_VALID)
        const engine = SigilBombRoom.dictionary;
        const isValid = engine
            ? engine.isValidNormalizedWord(this.config.dictionaryMode, glueWord, this.config.minWordLength)
            : ALWAYS_VALID.has(glueWord);
        if (!isValid) {
            const message = this.config.dictionaryMode === "dofus"
                ? "Ce mot n'existe pas dans le monde des Douze !"
                : "Mot inconnu au dictionnaire !";
            this.io.to(socketId).emit("bomb:word-error", { message });
            return;
        }

        // ── SUCCESS ──
        this.usedWordsInSession.add(glueWord);
        current.wordsFound++;

        // Score enrichi — barème serveur (longueur, rapidité, combo, mot Dofus).
        const breakdown = computeBombScore({
            wordLength: glueWord.length,
            isDofusWord: engine ? engine.isDofusWord(glueWord) : false,
            remainingTime: this.timeLeft,
            maxTurnTime: effectiveTurnTime(this.config.turnTime, this.isSuddenDeath),
            comboBefore: current.combo,
        });
        current.combo++;
        current.score += breakdown.total;

        // Obtenir la version affichable avec espaces si mot composé
        const parts = engine?.getDeconstruction(glueWord);
        const displayWord = (parts && parts.length > 1) ? parts.join(" ") : (word.trim().toUpperCase() || glueWord);

        // Add to history
        this.lastFoundWords.unshift({ 
            word: displayWord, 
            playerName: current.userName, 
            playerId: current.id,
            isBot: !!current.isBot,
            points: breakdown.total,
        });
        if (this.lastFoundWords.length > 5) this.lastFoundWords.pop();

        // Track alphabet
        for (const char of glueWord) {
            if (char >= "A" && char <= "Z" && !current.alphabet.includes(char)) {
                current.alphabet.push(char);
            }
        }
        // Bonus life on full alphabet
        if (current.alphabet.length === 26) {
            current.lives++;
            current.alphabet = [];
            this.io.to(this.id).emit("bomb:bonus-life", { playerId: current.id });
        }

        this.io.to(this.id).emit("bomb:word-success", {
            word: displayWord,
            playerId: current.id,
            points: breakdown.total,
            score: current.score,
            combo: current.combo,
            breakdown,
        });

        this.exchangesPlayed++;

        // ── SUDDEN DEATH TRACKING ──
        const survivors = this.players.filter(p => !p.isSpectator && p.lives > 0);
        if (survivors.length === 2 && this.config.suddenDeathEnabled) {
            this.suddenDeathExchanges++;
            // Avertissement en amont : quelques échanges avant d'activer la mort subite.
            if (!this.isSuddenDeath && !this.suddenDeathWarned
                && this.suddenDeathExchanges >= Math.max(1, this.config.suddenDeathExchanges - 3)) {
                this.suddenDeathWarned = true;
                const exchangesLeft = Math.max(1, this.config.suddenDeathExchanges - this.suddenDeathExchanges);
                this.io.to(this.id).emit("bomb:sudden-death-soon", {
                    exchangesLeft,
                    reductionPercent: 30,
                });
            }
            if (this.suddenDeathExchanges >= this.config.suddenDeathExchanges && !this.isSuddenDeath) {
                this.isSuddenDeath = true;
                this.io.to(this.id).emit("bomb:sudden-death", {
                    reductionPercent: 30,
                    newTime: effectiveTurnTime(this.config.turnTime, true)
                });
                logger.info(`[SigilBomb:${this.id}] SUDDEN DEATH ACTIVATED`);
            }
        }

        // La bombe se transmet avec le temps restant (jamais remise à plein).
        this.stopTimer();
        this.nextTurn(true);
    }

    // ── End Game ─────────────────────────────────────────────────
    private endGame() {
        try {
            this.state = "GAME_END";
            this.stopTimer();

            const participants = this.players.filter((p) => !p.isSpectator);
            const connectedSurvivors = participants.filter((p) => p.lives > 0 && p.isConnected);
            
            // Winner is the last connected survivor, or the highest scorer if everyone died/disconnected
            const winner = connectedSurvivors[0] || [...participants].sort((a, b) => {
                if (a.isConnected !== b.isConnected) return a.isConnected ? -1 : 1;
                if (b.score !== a.score) return b.score - a.score;
                return b.wordsFound - a.wordsFound;
            })[0];

            // Full leaderboard sorted by rank (score desc, then words found)
            const leaderboard = [...participants]
                .sort((a, b) => {
                    if (b.score !== a.score) return b.score - a.score;
                    return b.wordsFound - a.wordsFound;
                })
                .map((p, i) => ({
                    rank: i + 1,
                    id: p.id,
                    name: p.userName,
                    avatar: p.userAvatar,
                    wordsFound: p.wordsFound,
                    score: p.score,
                    lives: p.lives,
                    isBot: p.isBot,
                }));

            logger.info(`[SigilBomb:${this.id}] Game Ended. Winner: ${winner?.userName || 'None'}`);

            // ── Persist scores to DB (fire-and-forget, don't block the game loop) ──
            const guildId = this.guildId;
            const humanPlayers = participants.filter(p => !p.isBot && p.userId && p.userId !== 'bot');
            // Solo contre bot exclu du classement (comme Sigil-Guesser).
            if (isRankedBombMatch(this.config.isSoloMode, humanPlayers.length)) {
                Promise.all(humanPlayers.map(async (p) => {
                    const score = p.score;
                    const userId = p.userId!;
                    try {
                        const rank = await db.bombRank.upsert({
                            where: { guildId_userId: { guildId, userId } },
                            create: {
                                guildId,
                                userId,
                                userName: p.userName,
                                userAvatar: p.userAvatar,
                                bestScore: score,
                                totalPoints: score,
                                gamesPlayed: 1,
                            },
                            update: {
                                totalPoints: { increment: score },
                                gamesPlayed: { increment: 1 },
                                userName: p.userName,
                                userAvatar: p.userAvatar,
                            },
                        });
                        if (score > rank.bestScore) {
                            await db.bombRank.update({
                                where: { id: rank.id },
                                data: { bestScore: score },
                            });
                        }
                        await db.bombScore.create({
                            data: { guildId, userId, userName: p.userName, userAvatar: p.userAvatar, score },
                        });
                    } catch (dbErr) {
                        logger.error(`[SigilBomb:${this.id}] Failed to save score for ${p.userName}:`, dbErr as any);
                    }
                })).catch(err => logger.error(`[SigilBomb:${this.id}] Score persistence error:`, err));
            }

            // Emit explicit event then sync full state
            this.io.to(this.id).emit("bomb:game-end", {
                winnerId: winner?.id,
                winnerName: winner?.userName,
                winnerAvatar: winner?.userAvatar,
                wordsFound: winner?.wordsFound,
                winnerScore: winner?.score,
                leaderboard,
            });

            this.syncState();
        } catch (error) {
            logger.error(`[SigilBomb:${this.id}] Error in endGame:`, error as any);
            // Emergency fallback to Lobby to avoid bricking the room
            this.resetToLobby();
        }
    }

    // ── Restart ───────────────────────────────────────────────────
    public resetToLobby() {
        this.stopTimer();
        this.state = "LOBBY";
        this.currentSyllable = "";
        this.currentSyllableCategory = null;
        this.currentSyllableDifficulty = this.config.syllableDifficulty;
        this.recentSyllables = [];
        this.exchangesPlayed = 0;
        this.currentTurnIndex = 0;
        this.timeLeft = 0;
        this.usedWordsInSession.clear();
        // Keep connected players, reset stats
        this.players = this.players.filter((p) => p.isConnected || p.isBot);
        this.players.forEach((p) => {
            p.lives = this.config.startingLives;
            p.wordsFound = 0;
            p.score = 0;
            p.combo = 0;
            p.isReady = p.isBot || p.id === this.hostId;
        });
        // Reassign host if needed
        if (!this.players.find((p) => p.id === this.hostId && p.isConnected)) {
            const next = this.players.find((p) => p.isConnected && !p.isBot);
            if (next) { 
                this.hostId = next.id; 
                this.hostUserId = next.userId || null;
                next.isReady = true; 
            }
        }
        this.syncState();
    }

    // ── State Sync ────────────────────────────────────────────────
    private buildStatePayload() {
        return {
            id: this.id,
            state: this.state,
            players: this.players.map((p) => ({
                id: p.id,
                userId: p.userId,
                userName: p.userName,
                userAvatar: p.userAvatar,
                lives: p.lives,
                isConnected: p.isConnected,
                isSpectator: p.isSpectator,
                wordsFound: p.wordsFound,
                score: p.score,
                combo: p.combo,
                alphabet: p.alphabet,
                isReady: p.isReady,
                isBot: p.isBot,
            })),
            hostId: this.hostId,
            config: this.config,
            currentSyllable: this.currentSyllable,
            currentSyllableCategory: this.currentSyllableCategory,
            currentSyllableDifficulty: this.currentSyllableDifficulty,
            currentSyllablePartCount: this.currentSyllablePartCount,
            currentSyllableHintParts: this.currentSyllableHintParts,
            currentTurnIndex: this.currentTurnIndex,
            timeLeft: this.timeLeft,
            turnTimeMax: effectiveTurnTime(this.config.turnTime, this.isSuddenDeath),
            lastFoundWords: this.lastFoundWords,
            isSuddenDeath: this.isSuddenDeath,
        };
    }

    public syncState() {
        this.io.to(this.id).emit("bomb:sync", this.buildStatePayload());
    }

    /** Réponse ciblée à `bomb:sync:request` : pas de broadcast déclenché par un seul socket. */
    public syncStateTo(socket: Socket) {
        socket.emit("bomb:sync", this.buildStatePayload());
    }

    // ── Public Getters ────────────────────────────────────────────
    public getPublicInfo() {
        const connected = this.players.filter((p) => p.isConnected);
        const host = connected.find((p) => p.id === this.hostId && !p.isBot)
            ?? connected.find((p) => !p.isBot);
        return {
            roomId: this.id,
            playerCount: connected.filter((p) => !p.isSpectator).length,
            state: this.state,
            hostName: host?.userName || "Inconnu",
        };
    }

    public getPlayers() { return this.players; }
    public getState()   { return this.state;   }

    /** Libère tous les minuteurs (round, bots, frappe simulée) avant suppression de la salle. */
    public destroy() {
        this.stopTimer();
        this.clearBotTimeouts();
    }
}
