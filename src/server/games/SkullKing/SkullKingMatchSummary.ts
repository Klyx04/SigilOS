/**
 * Le Roi des Crânes — résumé public d'une partie terminée.
 *
 * Fonction pure (aucune I/O, aucun accès base) partagée par le salon et le
 * service de persistance : elle ne recopie que les données publiques de fin de
 * partie (participants, sièges, noms, scores finaux et par manche compacts,
 * gagnants, configuration). Jamais de main, de pioche ni de carte cachée.
 */
import type { GameState, ScoringMode, SkullKingConfig, Stance } from "@/lib/games/skull-king";

const MAX_SCORE = 1_000_000;
const MAX_NAME_LENGTH = 80;
const MAX_AVATAR_LENGTH = 500;
const MAX_ROUNDS = 50;

export type SkullKingRoundSummary = {
    round: number;
    bid: number;
    tricksWon: number;
    cardsDealt: number;
    outcome: "exact" | "glancing" | "miss";
    stance: Stance;
    base: number;
    bonusTotal: number;
    sideBet: number;
    total: number;
};

export interface SkullKingRecordedPlayer {
    seat: number;
    userId: string | null;
    name: string;
    avatar: string | null;
    isBot: boolean;
    left: boolean;
    absent: boolean;
    finalScore: number;
    placement: number;
    isWinner: boolean;
    rounds: SkullKingRoundSummary[];
}

export interface SkullKingMatchRecord {
    matchKey: string;
    guildId: string;
    roomId: string;
    status: "FINISHED";
    ruleVersion: string;
    config: SkullKingConfig;
    totalRounds: number;
    roundsPlayed: number;
    playerCount: number;
    winnerIds: string[];
    startedAt: Date;
    endedAt: Date;
    players: SkullKingRecordedPlayer[];
}

export interface SkullKingRoomPlayerMeta {
    id: string;
    userId: string | null;
    name: string;
    avatar?: string | null;
    isBot: boolean;
    left?: boolean;
    absent?: boolean;
}

export interface SkullKingFinishedMatchInput {
    guildId: string;
    matchKey: string;
    roomId: string;
    startedAt: number | Date;
    endedAt: number | Date;
    state: GameState;
    /** Métadonnées du salon (départ/absence, avatar) ; absentes en test pur. */
    roomPlayers?: readonly SkullKingRoomPlayerMeta[];
}

export function normalizeSummaryText(value: unknown, max: number): string {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function clampSummaryInt(value: unknown, min: number, max: number, fallback = 0): number {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.max(min, Math.min(max, Math.trunc(number)));
}

function toValidDate(value: number | Date | null | undefined): Date | null {
    if (value instanceof Date) {
        return Number.isFinite(value.getTime()) ? value : null;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
        const date = new Date(value);
        return Number.isFinite(date.getTime()) ? date : null;
    }
    return null;
}

function normalizeConfig(raw: Partial<SkullKingConfig> | null | undefined): SkullKingConfig {
    const scoringMode: ScoringMode = raw?.scoringMode === "rascal" ? "rascal" : "classic";
    const cannonball = Boolean(raw?.cannonball) && scoringMode === "rascal";
    const includeAdvanced = Boolean(raw?.includeAdvanced);
    const includeExtension = Boolean(raw?.includeExtension) && includeAdvanced;
    return {
        includeAdvanced,
        includeExtension,
        scoringMode,
        cannonball,
        piratePowers: Boolean(raw?.piratePowers),
    };
}

function normalizeOutcome(value: unknown): SkullKingRoundSummary["outcome"] {
    return value === "exact" || value === "glancing" || value === "miss" ? value : "miss";
}

function normalizeStance(value: unknown): Stance {
    return value === "cannonball" ? "cannonball" : "grapeshot";
}

/**
 * Transforme l'état final d'une partie en enregistrement public prêt à écrire.
 * Retourne `null` si la partie n'est pas en `GAME_END` ou si l'entrée est invalide.
 */
export function buildFinishedMatchRecord(
    input: SkullKingFinishedMatchInput,
): SkullKingMatchRecord | null {
    const state = input?.state;
    if (!state || state.phase !== "GAME_END") return null;

    const guildId = normalizeSummaryText(input.guildId, 80);
    const matchKey = normalizeSummaryText(input.matchKey, 120);
    const roomId = normalizeSummaryText(input.roomId, 64);
    if (!guildId || !matchKey || !roomId) return null;

    const startedAt = toValidDate(input.startedAt);
    const endedAt = toValidDate(input.endedAt);
    if (!startedAt || !endedAt) return null;
    const safeEndedAt = endedAt.getTime() < startedAt.getTime() ? startedAt : endedAt;

    const enginePlayers = Array.isArray(state.players) ? state.players : [];
    if (enginePlayers.length === 0) return null;

    const roomMetaById = new Map<string, SkullKingRoomPlayerMeta>();
    for (const entry of input.roomPlayers ?? []) {
        if (entry && typeof entry.id === "string") roomMetaById.set(entry.id, entry);
    }

    const roundHistory = Array.isArray(state.roundHistory)
        ? state.roundHistory.slice(0, MAX_ROUNDS)
        : [];

    const basePlayers = enginePlayers
        .slice(0, 9)
        .map((player) => {
            const meta = roomMetaById.get(player.id);
            const isBot = Boolean(player.isBot || meta?.isBot);
            const userId = isBot
                ? null
                : normalizeSummaryText(meta?.userId ?? player.id, 80) || null;
            const rounds: SkullKingRoundSummary[] = [];
            for (const entry of roundHistory) {
                const breakdown = entry?.scores?.find((score) => score.seat === player.seat);
                if (!breakdown) continue;
                rounds.push({
                    round: clampSummaryInt(entry.round, 1, MAX_ROUNDS, 1),
                    bid: clampSummaryInt(breakdown.bid, 0, MAX_ROUNDS, 0),
                    tricksWon: clampSummaryInt(breakdown.tricksWon, 0, MAX_ROUNDS, 0),
                    cardsDealt: clampSummaryInt(breakdown.cardsDealt, 0, MAX_ROUNDS, 0),
                    outcome: normalizeOutcome(breakdown.outcome),
                    stance: normalizeStance(breakdown.stance),
                    base: clampSummaryInt(breakdown.base, -MAX_SCORE, MAX_SCORE, 0),
                    bonusTotal: clampSummaryInt(breakdown.bonusTotal, -MAX_SCORE, MAX_SCORE, 0),
                    sideBet: clampSummaryInt(breakdown.sideBet, -MAX_SCORE, MAX_SCORE, 0),
                    total: clampSummaryInt(breakdown.total, -MAX_SCORE, MAX_SCORE, 0),
                });
            }
            return {
                seat: clampSummaryInt(player.seat, 0, 8, 0),
                userId,
                name:
                    normalizeSummaryText(meta?.name ?? player.name, MAX_NAME_LENGTH) || "Membre",
                avatar: normalizeSummaryText(meta?.avatar ?? null, MAX_AVATAR_LENGTH) || null,
                isBot,
                left: Boolean(meta?.left),
                absent: Boolean(meta?.absent),
                finalScore: clampSummaryInt(player.score, -MAX_SCORE, MAX_SCORE, 0),
                rounds,
            };
        })
        .sort((a, b) => a.seat - b.seat);

    // Placement avec ex æquo : même rang pour les scores égaux, puis saut (1, 1, 3).
    const scores = basePlayers.map((player) => player.finalScore);
    const maxScore = scores.length > 0 ? Math.max(...scores) : 0;

    const winnerSeats = new Set<number>(
        Array.isArray(state.winnerSeats) ? state.winnerSeats : [],
    );
    const winnerIdsFromState = Array.isArray(state.winnerIds) ? state.winnerIds : null;
    let winnerIds: string[];
    if (winnerIdsFromState && winnerIdsFromState.length > 0) {
        const knownIds = new Set(enginePlayers.map((player) => player.id));
        winnerIds = winnerIdsFromState.filter(
            (id): id is string => typeof id === "string" && knownIds.has(id),
        );
    } else if (winnerSeats.size > 0) {
        winnerIds = enginePlayers
            .filter((player) => winnerSeats.has(player.seat))
            .map((player) => player.id);
    } else {
        winnerIds = enginePlayers
            .filter((player) => player.score === maxScore)
            .map((player) => player.id);
    }
    const winnerIdSet = new Set(winnerIds);
    const winnerSeatSetFromIds = new Set(
        enginePlayers.filter((player) => winnerIdSet.has(player.id)).map((player) => player.seat),
    );

    const players: SkullKingRecordedPlayer[] = basePlayers.map((player) => {
        const placement = 1 + scores.filter((score) => score > player.finalScore).length;
        const isWinner =
            winnerIdSet.size > 0
                ? winnerSeatSetFromIds.has(player.seat)
                : winnerSeats.has(player.seat);
        return { ...player, placement, isWinner };
    });

    const roundsPlayed = clampSummaryInt(roundHistory.length, 0, MAX_ROUNDS, 0);
    const totalRounds = clampSummaryInt(state.totalRounds, 1, MAX_ROUNDS, 10);

    return {
        matchKey,
        guildId,
        roomId,
        status: "FINISHED",
        ruleVersion: normalizeSummaryText(state.ruleVersion, 20) || "2024.1",
        config: normalizeConfig(state.config),
        totalRounds,
        roundsPlayed,
        playerCount: players.length,
        winnerIds,
        startedAt,
        endedAt: safeEndedAt,
        players,
    };
}
