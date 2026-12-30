/**
 * Skull King — types du moteur pur (état, actions, vues internes, scorings).
 * Règles de référence : rulebook 2024 + décisions SigilOS §1.10 du plan.
 */

import type { CardId, PiratePower, StandardSuit, Suit } from "./catalog";
import type { RngInput } from "./rng";

export const RULE_VERSION = "2024.1" as const;

export type ScoringMode = "classic" | "rascal";
export type Stance = "grapeshot" | "cannonball";
export type TigressDeclaration = "pirate" | "escape";
export type ZeroFourteenValue = 0 | 14;

export interface SkullKingConfig {
    includeAdvanced: boolean;
    includeExtension: boolean;
    scoringMode: ScoringMode;
    /** Variante Cannonball/Grapeshot (Rascal uniquement) : choix simultané après révélation des mises. */
    cannonball: boolean;
    /** Pouvoirs des 5 Pirates de base (option §1.7). Mary/Second de l'extension ont leur pouvoir intrinsèque. */
    piratePowers: boolean;
}

export const DEFAULT_SKULL_KING_CONFIG: SkullKingConfig = Object.freeze({
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
});

export type Phase =
    | "LOBBY"
    | "ROUND_START"
    | "BIDDING"
    | "BID_REVEAL"
    | "TRICK_PLAY"
    | "TRICK_RESOLVE"
    | "ABILITY_PENDING"
    | "ROUND_SCORING"
    | "GAME_END"
    | "ABORTED";

export type SkullKingErrorCode =
    | "INVALID_CONFIG"
    | "INVALID_PLAYERS"
    | "PLAYER_NOT_FOUND"
    | "NOT_HOST"
    | "INVALID_PHASE"
    | "NOT_YOUR_TURN"
    | "INVALID_ACTION"
    | "INVALID_BID"
    | "ALREADY_BID"
    | "INVALID_STANCE"
    | "INVALID_CARD"
    | "CARD_NOT_IN_HAND"
    | "ILLEGAL_CARD"
    | "MISSING_DECLARATION"
    | "INVALID_DECLARATION"
    | "INVALID_TARGET"
    | "INVALID_DISCARD"
    | "INVALID_BET"
    | "INVALID_BID_ADJUST"
    | "STALE_VERSION"
    | "TRICK_NOT_READY"
    | "PENDING_ABILITY_MISMATCH"
    | "INVALID_ABILITY"
    | "GAME_OVER";

export class SkullKingError extends Error {
    readonly code: SkullKingErrorCode;

    constructor(code: SkullKingErrorCode, message: string) {
        super(message);
        this.name = "SkullKingError";
        this.code = code;
    }
}

export interface CreateGamePlayer {
    id: string;
    name: string;
    isBot?: boolean;
}

export interface CreateGameInput {
    players: readonly CreateGamePlayer[];
    config?: Partial<SkullKingConfig>;
    rng: RngInput;
}

export interface PlayerState {
    id: string;
    name: string;
    seat: number;
    isBot: boolean;
    /** Main secrète (jamais exposée aux autres joueurs). */
    hand: CardId[];
    /** Mise secrète jusqu'à BID_REVEAL ; modifiable par Harry le Géant (+/-1). */
    bid: number | null;
    bidSubmitted: boolean;
    tricksWon: number;
    score: number;
    rascalBet: 0 | 10 | 20 | null;
    stance: Stance | null;
    stanceChosen: boolean;
    harryAdjusted: boolean;
}

export interface GhostState {
    seat: number;
    hand: CardId[];
    tricksWon: number;
}

export type RemovedReason = "davy" | "plank" | "whale" | "stingray";

export interface TrickPlay {
    /** Siège de l'acteur : 0..n-1, ou 2 (GHOST_SEAT) pour le fantôme à 2 joueurs. */
    seat: number;
    cardId: CardId;
    tigress?: TigressDeclaration;
    zeroFourteen?: ZeroFourteenValue;
    wildSuit?: StandardSuit;
    /** Carte supplémentaire jouée après tous via la Dernière Salve. */
    isExtraVolley: boolean;
}

export interface ResolvedPlay extends TrickPlay {
    removed: RemovedReason | null;
}

export interface TrickState {
    /** Index 0-based du pli dans la manche. */
    index: number;
    leaderSeat: number;
    plays: TrickPlay[];
    demandedSuit: Suit | null;
    /** Aucune couleur fixée : le prochain numéroté la fixe (Fuites/Planche/Casier/Salve en tête). */
    suitOpen: boolean;
    /** Aucune couleur à suivre pour tout le pli (personnage/créature en tête, ou après ouverture). */
    suitLockedFree: boolean;
    /** Dernière Salve jouée : la carte supplémentaire est attendue. */
    volleyOwnerSeat: number | null;
    extraVolleySeat: number | null;
    extraVolleyDone: boolean;
    skippedSeats: number[];
    plankPrompted: boolean;
    plankTargetCardId: CardId | null;
}

export interface LootAlliance {
    lootSeat: number;
    winnerSeat: number;
}

export interface TrickRecord {
    trickIndex: number;
    leaderSeat: number;
    plays: ResolvedPlay[];
    winnerSeat: number | null;
    winningPlayIndex: number | null;
    destroyed: boolean;
    discarded: boolean;
    nextLeaderSeat: number;
    davySeat: number | null;
    davyDestroyedCardIds: CardId[];
    removedPirateCardIds: CardId[];
    activeCreature: "kraken" | "whale" | "stingray" | null;
    lootAlliances: LootAlliance[];
    volleyOwnerSeat: number | null;
}

export interface BonusLine {
    kind:
        | "fourteenStandard"
        | "fourteenTrump"
        | "mermaidByPirate"
        | "pirateBySkullKing"
        | "skullKingByMermaid"
        | "secondCaptured"
        | "eightCaptured"
        | "sevenCaptured"
        | "lootAlliance"
        | "davyCreatures";
    /** Points bruts avant multiplicateur Rascal / réussite de mise. */
    points: number;
    cardId?: CardId;
}

export type ScoreOutcome = "exact" | "glancing" | "miss";

export interface RoundScoreBreakdown {
    round: number;
    seat: number;
    bid: number;
    tricksWon: number;
    cardsDealt: number;
    scoringMode: ScoringMode;
    stance: Stance;
    outcome: ScoreOutcome;
    base: number;
    bonusLines: BonusLine[];
    /** Bonus effectivement crédités (0 si mise ratée, moitié si Glancing Blow, plein si exact). */
    bonusTotal: number;
    sideBet: number;
    total: number;
}

export interface RoundHistoryEntry {
    round: number;
    cardsDealt: number;
    scores: RoundScoreBreakdown[];
}

export interface CopiedPower {
    cardId: CardId;
    power: PiratePower;
}

export interface FirstMateContext {
    playerId: number;
    firstMateCardId: CardId;
    remaining: CopiedPower[];
}

interface AbilityBase {
    playerId: number;
    sourceCardId: CardId;
    resume?: FirstMateContext;
}

export type AbilityPrompt =
    | (AbilityBase & { kind: "offer"; power: PiratePower })
    | (AbilityBase & { kind: "rosieLeader"; options: number[] })
    | (AbilityBase & { kind: "bendtDiscard"; drawn: CardId[]; mustDiscard: number })
    | (AbilityBase & { kind: "rascalBet" })
    | (AbilityBase & { kind: "juanitaPeek" })
    | (AbilityBase & { kind: "harryBid" })
    | (AbilityBase & { kind: "maryTarget"; options: number[] })
    | (AbilityBase & { kind: "walkPlankTarget"; options: CardId[] })
    | { kind: "firstMate"; playerId: number; sourceCardId: CardId; available: CopiedPower[] };

export interface GameEvent {
    type:
        | "GAME_STARTED"
        | "ROUND_STARTED"
        | "BID_SUBMITTED"
        | "BIDS_REVEALED"
        | "STANCE_CHOSEN"
        | "CARD_PLAYED"
        | "TRICK_RESOLVED"
        | "POWER_USED"
        | "POWER_DECLINED"
        | "FORCED_CARD_SET"
        | "PEEKED"
        | "ROUND_SCORED"
        | "GAME_ENDED"
        | "GAME_ABORTED"
        | "REMATCH_STARTED";
    seat?: number;
    targetSeat?: number;
    round?: number;
    cardsDealt?: number;
    roundLeaderSeat?: number;
    trickIndex?: number;
    winnerSeat?: number | null;
    winnerSeats?: number[];
    destroyed?: boolean;
    discarded?: boolean;
    power?: PiratePower;
    cardId?: CardId;
    tigress?: TigressDeclaration;
    zeroFourteen?: ZeroFourteenValue;
    wildSuit?: StandardSuit;
    isExtraVolley?: boolean;
    stance?: Stance;
    bids?: { seat: number; bid: number }[];
}

export interface GameState {
    ruleVersion: typeof RULE_VERSION;
    version: number;
    phase: Phase;
    config: SkullKingConfig;
    hostPlayerId: string;
    players: PlayerState[];
    ghost: GhostState | null;
    round: number;
    totalRounds: number;
    cardsDealt: number;
    roundLeaderSeat: number;
    /** Pioche non distribuée de la manche en cours (ordre secret). */
    drawPile: CardId[];
    /** Défausses face cachée (Bendt). */
    discardPile: CardId[];
    turnSeat: number | null;
    trick: TrickState | null;
    roundTricks: TrickRecord[];
    tricksCompleted: number;
    skipFinalTrickSeats: number[];
    /** Carte forcée par Mary Thorne pour le prochain pli (secrète, indexée par siège). */
    forcedCards: Record<number, CardId | null>;
    /** Cartes non distribuées vues en privé par Juanita (jamais exposées aux autres). */
    peeksBySeat: Record<number, CardId[]>;
    bidsRevealed: boolean;
    pendingAbility: AbilityPrompt | null;
    pendingNextLeaderSeat: number | null;
    lastResolution: TrickRecord | null;
    roundScore: RoundScoreBreakdown[] | null;
    roundHistory: RoundHistoryEntry[];
    winnerSeats: number[] | null;
    winnerIds: string[] | null;
    events: GameEvent[];
    appliedActionIds: string[];
}

interface ActionBase {
    /** Identifiant d'action idempotent (optionnel mais recommandé côté serveur). */
    actionId?: string;
    expectedVersion?: number;
}

export type PlayCardAction = ActionBase & {
    type: "PLAY_CARD";
    playerId: string;
    cardId: CardId;
    tigress?: TigressDeclaration;
    zeroFourteen?: ZeroFourteenValue;
    wildSuit?: StandardSuit;
};

export type SkullKingAction =
    | (ActionBase & { type: "START_GAME"; playerId: string })
    | (ActionBase & { type: "SUBMIT_BID"; playerId: string; bid: number })
    | (ActionBase & { type: "BEGIN_TRICKS"; playerId: string })
    | (ActionBase & { type: "CHOOSE_STANCE"; playerId: string; stance: Stance })
    | PlayCardAction
    | (ActionBase & { type: "RESOLVE_TRICK"; playerId: string })
    | (ActionBase & { type: "ABILITY_USE"; playerId: string; power?: PiratePower })
    | (ActionBase & { type: "ABILITY_SKIP"; playerId: string })
    | (ActionBase & { type: "ABILITY_CHOOSE_LEADER"; playerId: string; targetSeat: number })
    | (ActionBase & { type: "ABILITY_EXCHANGE"; playerId: string; discardCardIds: CardId[] })
    | (ActionBase & { type: "ABILITY_SIDE_BET"; playerId: string; amount: 0 | 10 | 20 })
    | (ActionBase & { type: "ABILITY_PEEK"; playerId: string })
    | (ActionBase & { type: "ABILITY_ADJUST_BID"; playerId: string; delta: -1 | 0 | 1 })
    | (ActionBase & { type: "ABILITY_FORCE_CARD"; playerId: string; targetSeat: number })
    | (ActionBase & { type: "CHOOSE_WALK_PLANK_TARGET"; playerId: string; cardId: CardId })
    | (ActionBase & { type: "CONTINUE_ROUND"; playerId: string })
    | (ActionBase & { type: "REMATCH"; playerId: string })
    | (ActionBase & { type: "ABORT"; playerId: string });

export interface CardPlayOption {
    cardId: CardId;
    tigress?: TigressDeclaration;
    zeroFourteen?: ZeroFourteenValue;
    wildSuit?: StandardSuit;
    isExtraVolley: boolean;
}
