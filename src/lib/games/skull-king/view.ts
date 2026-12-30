/**
 * Skull King — vue filtrée par joueur (`viewFor`).
 * Ne contient JAMAIS les mains adverses, l'ordre de la pioche, les cartes non
 * distribuées (sauf `peekedCards` privé de Juanita), les défausses face cachée
 * ni l'identité d'une carte forcée par Mary Thorne (sauf pour son propre
 * propriétaire). La vue est une copie détachée de l'état interne.
 */

import type { CardId, Suit } from "./catalog";
import { getPlayerById } from "./legal-moves";
import type {
    AbilityPrompt,
    BonusLine,
    CopiedPower,
    GameEvent,
    GameState,
    LootAlliance,
    ResolvedPlay,
    RoundHistoryEntry,
    RoundScoreBreakdown,
    SkullKingConfig,
    Stance,
    TrickRecord,
} from "./types";

export interface PlayerPublicView {
    id: string;
    name: string;
    seat: number;
    isBot: boolean;
    handCount: number;
    /** Masquée tant que `bidsRevealed` est faux. */
    bid: number | null;
    bidSubmitted: boolean;
    tricksWon: number;
    score: number;
    hasForcedCard: boolean;
    rascalBet: 0 | 10 | 20 | null;
    /** Masquée pendant le choix simultané Grapeshot/Cannonball. */
    stance: Stance | null;
}

export interface SelfView extends PlayerPublicView {
    hand: CardId[];
    /** Toujours visible par soi-même, y compris pendant BIDDING. */
    bid: number | null;
    forcedCard: CardId | null;
    stanceChosen: boolean;
    /** Cartes non distribuées vues en privé via Juanita (uniquement soi). */
    peekedCards: CardId[] | null;
}

export interface GhostPublicView {
    seat: number;
    handCount: number;
    tricksWon: number;
    hasForcedCard: boolean;
}

export interface TrickPlayView {
    seat: number;
    cardId: CardId;
    tigress?: "pirate" | "escape";
    zeroFourteen?: 0 | 14;
    wildSuit?: "G" | "Y" | "B";
    isExtraVolley: boolean;
}

export interface ResolvedPlayView extends TrickPlayView {
    removed: ResolvedPlay["removed"];
}

export interface TrickView {
    index: number;
    leaderSeat: number;
    plays: TrickPlayView[];
    demandedSuit: Suit | null;
    suitOpen: boolean;
    suitLockedFree: boolean;
    extraVolleySeat: number | null;
    extraVolleyDone: boolean;
    skippedSeats: number[];
}

export interface TrickRecordView {
    trickIndex: number;
    leaderSeat: number;
    plays: ResolvedPlayView[];
    winnerSeat: number | null;
    winningPlayIndex: number | null;
    destroyed: boolean;
    discarded: boolean;
    nextLeaderSeat: number;
    davySeat: number | null;
    davyDestroyedCardIds: CardId[];
    removedPirateCardIds: CardId[];
    activeCreature: TrickRecord["activeCreature"];
    lootAlliances: LootAlliance[];
    volleyOwnerSeat: number | null;
}

export interface PendingAbilityView {
    kind: AbilityPrompt["kind"];
    playerId: number;
    /** Présent uniquement pour le joueur propriétaire de la capacité. */
    prompt?: AbilityPrompt;
}

export interface PlayerView {
    ruleVersion: GameState["ruleVersion"];
    version: number;
    phase: GameState["phase"];
    config: SkullKingConfig;
    hostPlayerId: string;
    round: number;
    totalRounds: number;
    cardsDealt: number;
    roundLeaderSeat: number;
    turnSeat: number | null;
    bidsRevealed: boolean;
    drawPileCount: number;
    discardPileCount: number;
    self: SelfView | null;
    players: PlayerPublicView[];
    ghost: GhostPublicView | null;
    trick: TrickView | null;
    roundTricks: TrickRecordView[];
    lastResolution: TrickRecordView | null;
    pendingAbility: PendingAbilityView | null;
    roundScore: RoundScoreBreakdown[] | null;
    roundHistory: RoundHistoryEntry[];
    winnerSeats: number[] | null;
    winnerIds: string[] | null;
    events: GameEvent[];
}

function clonePlay(play: TrickPlayView): TrickPlayView {
    const copy: TrickPlayView = {
        seat: play.seat,
        cardId: play.cardId,
        isExtraVolley: play.isExtraVolley,
    };
    if (play.tigress !== undefined) copy.tigress = play.tigress;
    if (play.zeroFourteen !== undefined) copy.zeroFourteen = play.zeroFourteen;
    if (play.wildSuit !== undefined) copy.wildSuit = play.wildSuit;
    return copy;
}

function cloneResolvedPlay(play: ResolvedPlay): ResolvedPlayView {
    return { ...clonePlay(play), removed: play.removed };
}

function cloneTrickRecord(record: TrickRecord): TrickRecordView {
    return {
        trickIndex: record.trickIndex,
        leaderSeat: record.leaderSeat,
        plays: record.plays.map(cloneResolvedPlay),
        winnerSeat: record.winnerSeat,
        winningPlayIndex: record.winningPlayIndex,
        destroyed: record.destroyed,
        discarded: record.discarded,
        nextLeaderSeat: record.nextLeaderSeat,
        davySeat: record.davySeat,
        davyDestroyedCardIds: [...record.davyDestroyedCardIds],
        removedPirateCardIds: [...record.removedPirateCardIds],
        activeCreature: record.activeCreature,
        lootAlliances: record.lootAlliances.map((a) => ({ ...a })),
        volleyOwnerSeat: record.volleyOwnerSeat,
    };
}

function cloneBonusLine(line: BonusLine): BonusLine {
    const copy: BonusLine = { kind: line.kind, points: line.points };
    if (line.cardId !== undefined) copy.cardId = line.cardId;
    return copy;
}

function cloneBreakdown(breakdown: RoundScoreBreakdown): RoundScoreBreakdown {
    return {
        ...breakdown,
        bonusLines: breakdown.bonusLines.map(cloneBonusLine),
    };
}

function cloneHistory(entry: RoundHistoryEntry): RoundHistoryEntry {
    return {
        round: entry.round,
        cardsDealt: entry.cardsDealt,
        scores: entry.scores.map(cloneBreakdown),
    };
}

function cloneEvent(event: GameEvent): GameEvent {
    const copy: GameEvent = { ...event };
    if (event.winnerSeats) copy.winnerSeats = [...event.winnerSeats];
    if (event.bids) copy.bids = event.bids.map((bid) => ({ ...bid }));
    return copy;
}

function cloneCopied(entry: CopiedPower): CopiedPower {
    return { ...entry };
}

function clonePromptForOwner(prompt: AbilityPrompt): AbilityPrompt {
    switch (prompt.kind) {
        case "offer":
            return { ...prompt };
        case "rosieLeader":
            return { ...prompt, options: [...prompt.options] };
        case "bendtDiscard":
            return { ...prompt, drawn: [...prompt.drawn] };
        case "rascalBet":
            return { ...prompt };
        case "juanitaPeek":
            return { ...prompt };
        case "harryBid":
            return { ...prompt };
        case "maryTarget":
            return { ...prompt, options: [...prompt.options] };
        case "walkPlankTarget":
            return { ...prompt, options: [...prompt.options] };
        case "firstMate":
            return { ...prompt, available: prompt.available.map(cloneCopied) };
    }
}

function clonePromptWithoutResume(prompt: AbilityPrompt): AbilityPrompt {
    const copy = clonePromptForOwner(prompt);
    if ("resume" in copy) {
        const resume = copy.resume;
        if (resume) {
            copy.resume = {
                playerId: resume.playerId,
                firstMateCardId: resume.firstMateCardId,
                remaining: resume.remaining.map(cloneCopied),
            };
        }
    }
    return copy;
}

/**
 * Retourne la vue filtrée pour un joueur (ou un spectateur si `viewerId` est
 * null/inconnu). Aucune donnée secrète d'un autre joueur n'y figure.
 */
export function viewFor(state: GameState, viewerId: string | null): PlayerView {
    const viewer = viewerId === null ? null : getPlayerById(state, viewerId);
    const viewerSeat = viewer ? viewer.seat : null;
    const stancesRevealed = state.players.every((p) => p.stanceChosen);

    const players: PlayerPublicView[] = state.players.map((player) => ({
        id: player.id,
        name: player.name,
        seat: player.seat,
        isBot: player.isBot,
        handCount: player.hand.length,
        bid: state.bidsRevealed ? player.bid : null,
        bidSubmitted: player.bidSubmitted,
        tricksWon: player.tricksWon,
        score: player.score,
        hasForcedCard: Boolean(state.forcedCards[player.seat]),
        rascalBet: player.rascalBet,
        stance: stancesRevealed ? player.stance : null,
    }));

    let self: SelfView | null = null;
    if (viewer && viewerSeat !== null) {
        const peeked = state.peeksBySeat[viewerSeat];
        self = {
            id: viewer.id,
            name: viewer.name,
            seat: viewer.seat,
            isBot: viewer.isBot,
            handCount: viewer.hand.length,
            hand: [...viewer.hand],
            bid: viewer.bid,
            bidSubmitted: viewer.bidSubmitted,
            tricksWon: viewer.tricksWon,
            score: viewer.score,
            hasForcedCard: Boolean(state.forcedCards[viewerSeat]),
            forcedCard: state.forcedCards[viewerSeat] ?? null,
            rascalBet: viewer.rascalBet,
            stance: viewer.stance,
            stanceChosen: viewer.stanceChosen,
            peekedCards: peeked ? [...peeked] : null,
        };
    }

    const ghost: GhostPublicView | null = state.ghost
        ? {
              seat: state.ghost.seat,
              handCount: state.ghost.hand.length,
              tricksWon: state.ghost.tricksWon,
              hasForcedCard: Boolean(state.forcedCards[state.ghost.seat]),
          }
        : null;

    const trick: TrickView | null = state.trick
        ? {
              index: state.trick.index,
              leaderSeat: state.trick.leaderSeat,
              plays: state.trick.plays.map(clonePlay),
              demandedSuit: state.trick.demandedSuit,
              suitOpen: state.trick.suitOpen,
              suitLockedFree: state.trick.suitLockedFree,
              extraVolleySeat: state.trick.extraVolleySeat,
              extraVolleyDone: state.trick.extraVolleyDone,
              skippedSeats: [...state.trick.skippedSeats],
          }
        : null;

    let pendingAbility: PendingAbilityView | null = null;
    if (state.pendingAbility) {
        const prompt = state.pendingAbility;
        if (viewerSeat !== null && prompt.playerId === viewerSeat) {
            pendingAbility = {
                kind: prompt.kind,
                playerId: prompt.playerId,
                prompt: clonePromptWithoutResume(prompt),
            };
        } else {
            pendingAbility = { kind: prompt.kind, playerId: prompt.playerId };
        }
    }

    return {
        ruleVersion: state.ruleVersion,
        version: state.version,
        phase: state.phase,
        config: { ...state.config },
        hostPlayerId: state.hostPlayerId,
        round: state.round,
        totalRounds: state.totalRounds,
        cardsDealt: state.cardsDealt,
        roundLeaderSeat: state.roundLeaderSeat,
        turnSeat: state.turnSeat,
        bidsRevealed: state.bidsRevealed,
        drawPileCount: state.drawPile.length,
        discardPileCount: state.discardPile.length,
        self,
        players,
        ghost,
        trick,
        roundTricks: state.roundTricks.map(cloneTrickRecord),
        lastResolution: state.lastResolution ? cloneTrickRecord(state.lastResolution) : null,
        pendingAbility,
        roundScore: state.roundScore ? state.roundScore.map(cloneBreakdown) : null,
        roundHistory: state.roundHistory.map(cloneHistory),
        winnerSeats: state.winnerSeats ? [...state.winnerSeats] : null,
        winnerIds: state.winnerIds ? [...state.winnerIds] : null,
        events: state.events.map(cloneEvent),
    };
}

/** Signature utilitaire pour les tests de fuite / bots : sérialise une vue. */
export function serializeViewFor(state: GameState, viewerId: string | null): string {
    return JSON.stringify(viewFor(state, viewerId));
}


