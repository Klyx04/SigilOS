import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const h = vi.hoisted(() => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    const db = {
        skullKingMatch: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            count: vi.fn(),
            deleteMany: vi.fn(),
        },
        skullKingRank: {
            findMany: vi.fn(),
            createMany: vi.fn(),
            updateMany: vi.fn(),
            count: vi.fn(),
            deleteMany: vi.fn(),
        },
        skullKingScore: {
            findMany: vi.fn(),
            count: vi.fn(),
            deleteMany: vi.fn(),
        },
        skullKingMatchPlayer: {
            count: vi.fn(),
            deleteMany: vi.fn(),
        },
        userProfile: { findFirst: vi.fn(), findMany: vi.fn() },
        miniGameStatus: { findUnique: vi.fn() },
        $transaction: vi.fn(),
    };
    return {
        logger,
        db,
        authMock: vi.fn(),
        getUserContextMock: vi.fn(),
        isModuleEnabledMock: vi.fn(),
        availabilityMock: vi.fn(),
    };
});

vi.mock("@/lib/prisma", () => ({ db: h.db }));
vi.mock("@/lib/logger", () => ({ logger: h.logger }));
vi.mock("@/auth", () => ({ auth: h.authMock }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: h.getUserContextMock }));
vi.mock("@/server/actions/module-actions", () => ({ isModuleEnabled: h.isModuleEnabledMock }));
vi.mock("@/server/games/mini-games-status", () => ({
    getMiniGameAvailability: h.availabilityMock,
    MINI_GAME_IDS: { SKULLKING: "skullking" },
}));

import {
    buildFinishedMatchRecord,
    getGuildLeaderboard,
    getMemberHistory,
    getRecentMatches,
    recordFinishedMatch,
    type SkullKingFinishedMatchInput,
    type SkullKingMatchRecord,
} from "@/server/games/SkullKing/SkullKingPersistence";
import { SkullKingRoom } from "@/server/games/SkullKing/SkullKingRoom";
import { getSkullKingPalmares } from "@/server/actions/skull-king-stats-actions";
import { GUILD_SCOPED_TABLES } from "@/server/guild-scoped-tables";
import {
    SkullKingPalmaresSection,
    SkullKingRoomBrowser,
} from "@/components/games/skull-king/SkullKingLobby";
import {
    createSeededRng,
    getLegalActions,
    type GameState,
    type SkullKingAction,
} from "@/lib/games/skull-king";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const MIGRATION = "prisma/migrations/20271231120000_add_skull_king_persistence/migration.sql";

function makeIo() {
    return {
        to: vi.fn(() => ({ emit: vi.fn() })),
        emit: vi.fn(),
    } as any;
}

function roundScore(round: number, seat: number, total: number) {
    return {
        round,
        seat,
        bid: 1,
        tricksWon: 1,
        cardsDealt: round,
        scoringMode: "classic" as const,
        stance: "grapeshot" as const,
        outcome: "exact" as const,
        base: 20,
        bonusLines: [
            {
                kind: "pirateBySkullKing" as const,
                points: 30,
                cardId: "X_SKULL_KING",
            },
        ],
        bonusTotal: 30,
        sideBet: 0,
        total,
    };
}

function makeFinalState(overrides: Record<string, unknown> = {}): GameState {
    return {
        ruleVersion: "2024.1",
        version: 42,
        phase: "GAME_END",
        config: {
            includeAdvanced: true,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: false,
        },
        hostPlayerId: "u-alice",
        players: [
            {
                id: "u-alice",
                name: "Alice",
                seat: 0,
                isBot: false,
                hand: ["G14", "X_KRAKEN"],
                bid: 1,
                bidSubmitted: true,
                tricksWon: 1,
                score: 120,
                rascalBet: null,
                stance: null,
                stanceChosen: false,
                harryAdjusted: false,
            },
            {
                id: "u-bob",
                name: "Bob",
                seat: 1,
                isBot: false,
                hand: ["K14"],
                bid: 1,
                bidSubmitted: true,
                tricksWon: 1,
                score: 120,
                rascalBet: null,
                stance: null,
                stanceChosen: false,
                harryAdjusted: false,
            },
            {
                id: "bot-1",
                name: "Mousse",
                seat: 2,
                isBot: true,
                hand: ["X_WHALE"],
                bid: 0,
                bidSubmitted: true,
                tricksWon: 0,
                score: 50,
                rascalBet: null,
                stance: null,
                stanceChosen: false,
                harryAdjusted: false,
            },
        ],
        ghost: null,
        round: 3,
        totalRounds: 3,
        cardsDealt: 3,
        roundLeaderSeat: 0,
        drawPile: ["P_MARY"],
        discardPile: [],
        turnSeat: null,
        trick: null,
        roundTricks: [],
        tricksCompleted: 3,
        skipFinalTrickSeats: [],
        forcedCards: { 0: "X_SKULL_KING" },
        peeksBySeat: { 0: ["X_KRAKEN"] },
        bidsRevealed: true,
        pendingAbility: null,
        pendingNextLeaderSeat: null,
        lastResolution: null,
        roundScore: null,
        roundHistory: [
            {
                round: 1,
                cardsDealt: 1,
                scores: [roundScore(1, 0, 20), roundScore(1, 1, 20), roundScore(1, 2, 10)],
            },
            {
                round: 2,
                cardsDealt: 2,
                scores: [roundScore(2, 0, 100), roundScore(2, 1, 100), roundScore(2, 2, 40)],
            },
        ],
        winnerSeats: [0, 1],
        winnerIds: ["u-alice", "u-bob"],
        events: [],
        appliedActionIds: [],
        ...overrides,
    } as GameState;
}

function makeInput(overrides: Partial<SkullKingFinishedMatchInput> = {}): SkullKingFinishedMatchInput {
    return {
        guildId: "guild-1",
        matchKey: "SK-TEST:match-1",
        roomId: "SK-TEST",
        startedAt: new Date("2026-12-31T10:00:00.000Z"),
        endedAt: new Date("2026-12-31T10:30:00.000Z"),
        state: makeFinalState(),
        roomPlayers: [
            { id: "u-alice", userId: "u-alice", name: "Alice", avatar: "https://cdn/a.png", isBot: false },
            {
                id: "u-bob",
                userId: "u-bob",
                name: "Bob",
                avatar: null,
                isBot: false,
                left: true,
                absent: false,
            },
            { id: "bot-1", userId: null, name: "Mousse", isBot: true },
        ],
        ...overrides,
    };
}

function fullRecord(): SkullKingMatchRecord {
    const record = buildFinishedMatchRecord(makeInput());
    if (!record) throw new Error("Record attendu");
    return record;
}

function setupTransaction() {
    h.db.$transaction.mockImplementation(async (arg: unknown) => {
        if (typeof arg === "function") return (arg as (tx: unknown) => unknown)(h.db);
        return Promise.all(arg as unknown[]);
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    setupTransaction();
    h.db.skullKingMatch.findUnique.mockResolvedValue(null);
    h.db.skullKingMatch.create.mockResolvedValue({ id: "match-1" });
    h.db.skullKingRank.findMany.mockResolvedValue([]);
    h.db.skullKingRank.createMany.mockResolvedValue({ count: 0 });
    h.db.skullKingRank.updateMany.mockResolvedValue({ count: 1 });
    h.authMock.mockResolvedValue({ user: { id: "user-session" } });
    h.getUserContextMock.mockResolvedValue({
        isAuthenticated: true,
        isMember: true,
        canViewMiniGames: true,
        isSuperAdmin: false,
    });
    h.isModuleEnabledMock.mockResolvedValue(true);
    h.availabilityMock.mockResolvedValue({ isEnabled: true, message: "" });
});

describe("Skull King — schéma Prisma et migration additive", () => {
    it("déclare les quatre modèles, unicités, index et suppression en cascade", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).toMatch(/model SkullKingMatch \{[\s\S]*?matchKey\s+String\s+@unique/);
        expect(schema).toMatch(/model SkullKingMatch \{[\s\S]*?@@index\(\[guildId, endedAt\]\)/);
        expect(schema).toMatch(
            /model SkullKingMatchPlayer \{[\s\S]*?@@unique\(\[matchId, seat\]\)/,
        );
        expect(schema).toMatch(/model SkullKingScore \{[\s\S]*?@@unique\(\[matchId, userId\]\)/);
        expect(schema).toMatch(
            /model SkullKingRank \{[\s\S]*?@@unique\(\[guildId, userId\]\)/,
        );
        expect(schema).toMatch(
            /model SkullKingMatchPlayer \{[\s\S]*?match\s+SkullKingMatch\s+@relation\(fields: \[matchId\], references: \[id\], onDelete: Cascade\)/,
        );
    });

    it("écrit une migration manuelle additive et idempotente, sans DROP ni ALTER destructif", () => {
        const sql = read(MIGRATION);
        for (const table of [
            "SkullKingMatch",
            "SkullKingMatchPlayer",
            "SkullKingScore",
            "SkullKingRank",
        ]) {
            expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
        }
        expect(sql).toContain(
            'CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingMatch_matchKey_key" ON "SkullKingMatch"("matchKey")',
        );
        expect(sql).toContain(
            'CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingMatchPlayer_matchId_seat_key" ON "SkullKingMatchPlayer"("matchId", "seat")',
        );
        expect(sql).toContain(
            'CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingScore_matchId_userId_key" ON "SkullKingScore"("matchId", "userId")',
        );
        expect(sql).toContain(
            'CREATE UNIQUE INDEX IF NOT EXISTS "SkullKingRank_guildId_userId_key" ON "SkullKingRank"("guildId", "userId")',
        );
        expect(sql).toContain(
            'CREATE INDEX IF NOT EXISTS "SkullKingMatch_guildId_endedAt_idx" ON "SkullKingMatch"("guildId", "endedAt")',
        );
        expect(sql).toContain("ON DELETE CASCADE");
        expect(sql).not.toMatch(/\bDROP\b/i);
        expect(sql).not.toMatch(/\bDELETE FROM\b/i);
    });
});

describe("Skull King — mapping public de fin de partie", () => {
    it("ne retient que les données publiques (jamais main, pioche, cartes ou bonus détaillés)", () => {
        const record = buildFinishedMatchRecord(makeInput());
        expect(record).not.toBeNull();
        expect(record!.guildId).toBe("guild-1");
        expect(record!.roomId).toBe("SK-TEST");
        expect(record!.status).toBe("FINISHED");
        expect(record!.config).toEqual({
            includeAdvanced: true,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: false,
        });
        expect(record!.players.map((player) => [player.seat, player.placement, player.isWinner])).toEqual([
            [0, 1, true],
            [1, 1, true],
            [2, 3, false],
        ]);
        expect(record!.players[0].userId).toBe("u-alice");
        expect(record!.players[1].left).toBe(true);
        expect(record!.players[2].isBot).toBe(true);
        expect(record!.players[2].userId).toBeNull();
        expect(record!.players[0].rounds).toHaveLength(2);
        expect(record!.players[0].rounds[0]).toEqual({
            round: 1,
            bid: 1,
            tricksWon: 1,
            cardsDealt: 1,
            outcome: "exact",
            stance: "grapeshot",
            base: 20,
            bonusTotal: 30,
            sideBet: 0,
            total: 20,
        });
        const serialized = JSON.stringify(record);
        for (const secret of [
            "hand",
            "drawPile",
            "forcedCards",
            "peeksBySeat",
            "G14",
            "K14",
            "X_KRAKEN",
            "X_WHALE",
            "X_SKULL_KING",
            "P_MARY",
            "bonusLines",
            "cardId",
        ]) {
            expect(serialized, secret).not.toContain(secret);
        }
    });

    it("refuse une partie qui n'est pas en GAME_END ou des métadonnées invalides", () => {
        expect(
            buildFinishedMatchRecord(makeInput({ state: makeFinalState({ phase: "ROUND_SCORING" }) })),
        ).toBeNull();
        expect(buildFinishedMatchRecord(makeInput({ guildId: "" }))).toBeNull();
        expect(buildFinishedMatchRecord(makeInput({ matchKey: "" }))).toBeNull();
        expect(buildFinishedMatchRecord(makeInput({ startedAt: Number.NaN }))).toBeNull();
        expect(
            buildFinishedMatchRecord(makeInput({ state: makeFinalState({ players: [] }) })),
        ).toBeNull();
    });

    it("déduit les gagnants des sièges ou du score max quand winnerIds manque (ex æquo)", () => {
        const record = buildFinishedMatchRecord(
            makeInput({ state: makeFinalState({ winnerIds: null, winnerSeats: [] }) }),
        );
        expect(record!.winnerIds).toEqual(["u-alice", "u-bob"]);
        expect(record!.players.filter((player) => player.isWinner).map((p) => p.seat)).toEqual([
            0, 1,
        ]);
    });
});

describe("Skull King — persistance idempotente et classement", () => {
    it("écrit la partie, les participants, les scores humains et le classement (bots exclus)", async () => {
        const record = fullRecord();
        const result = await recordFinishedMatch(record);
        expect(result).toEqual({ persisted: true, matchId: "match-1" });
        expect(h.db.skullKingMatch.findUnique).toHaveBeenCalledWith({
            where: { matchKey: "SK-TEST:match-1" },
            select: { id: true },
        });
        const createArgs = h.db.skullKingMatch.create.mock.calls[0][0];
        expect(createArgs.data).toMatchObject({
            matchKey: "SK-TEST:match-1",
            guildId: "guild-1",
            roomId: "SK-TEST",
            status: "FINISHED",
            playerCount: 3,
            roundsPlayed: 2,
            totalRounds: 3,
        });
        expect(createArgs.data.players.create).toHaveLength(3);
        expect(createArgs.data.players.create[2]).toMatchObject({
            seat: 2,
            userId: null,
            isBot: true,
            finalScore: 50,
            placement: 3,
            isWinner: false,
        });
        expect(createArgs.data.scores.create).toHaveLength(2);
        expect(createArgs.data.scores.create.map((s: any) => s.userId)).toEqual([
            "u-alice",
            "u-bob",
        ]);
        expect(createArgs.data.scores.create[0]).toMatchObject({
            guildId: "guild-1",
            userName: "Alice",
            userAvatar: "https://cdn/a.png",
            score: 120,
            placement: 1,
        });
        expect(createArgs.data.players.create[0].roundsJson).toHaveLength(2);
        expect(JSON.stringify(createArgs.data)).not.toMatch(/hand|drawPile|cardId|bonusLines/);

        expect(h.db.skullKingRank.findMany).toHaveBeenCalledWith({
            where: { guildId: "guild-1", userId: { in: ["u-alice", "u-bob"] } },
            select: { userId: true, bestScore: true },
        });
        expect(h.db.skullKingRank.createMany).toHaveBeenCalledWith({
            data: [
                expect.objectContaining({
                    guildId: "guild-1",
                    userId: "u-alice",
                    matches: 1,
                    wins: 1,
                    totalScore: 120,
                    bestScore: 120,
                }),
                expect.objectContaining({
                    guildId: "guild-1",
                    userId: "u-bob",
                    matches: 1,
                    wins: 1,
                    totalScore: 120,
                    bestScore: 120,
                }),
            ],
        });
        // Le bot n'apparaît jamais dans le classement humain.
        const rankPayload = JSON.stringify(h.db.skullKingRank.createMany.mock.calls);
        expect(rankPayload).not.toContain("bot-1");
        expect(rankPayload).not.toContain("Mousse");
    });

    it("idempotence : un double GAME_END / appel rejoué ne crée ni partie ni incrément", async () => {
        await recordFinishedMatch(fullRecord());
        expect(h.db.skullKingMatch.create).toHaveBeenCalledTimes(1);
        expect(h.db.skullKingRank.createMany).toHaveBeenCalledTimes(1);

        h.db.skullKingMatch.findUnique.mockResolvedValueOnce({ id: "match-1" });
        const second = await recordFinishedMatch(fullRecord());
        expect(second).toEqual({ persisted: false, matchId: "match-1" });
        expect(h.db.skullKingMatch.create).toHaveBeenCalledTimes(1);
        expect(h.db.skullKingRank.findMany).toHaveBeenCalledTimes(1);
        expect(h.db.skullKingRank.createMany).toHaveBeenCalledTimes(1);
    });

    it("double appel concurrent (contrainte unique P2002) : ignoré proprement", async () => {
        h.db.skullKingMatch.create.mockRejectedValueOnce({ code: "P2002" });
        const result = await recordFinishedMatch(fullRecord());
        expect(result).toEqual({ persisted: false });
        expect(h.logger.error).not.toHaveBeenCalled();
    });

    it("met à jour un rang existant avec garde d'état sur bestScore et incrémente wins/totalScore", async () => {
        h.db.skullKingRank.findMany.mockResolvedValueOnce([{ userId: "u-alice", bestScore: 100 }]);
        await recordFinishedMatch(fullRecord());
        // Bob est nouveau -> createMany ; Alice existante -> updateMany.
        const created = h.db.skullKingRank.createMany.mock.calls[0][0].data;
        expect(created.map((row: any) => row.userId)).toEqual(["u-bob"]);
        expect(h.db.skullKingRank.updateMany).toHaveBeenCalledWith({
            where: { guildId: "guild-1", userId: "u-alice" },
            data: {
                userName: "Alice",
                userAvatar: "https://cdn/a.png",
                matches: { increment: 1 },
                wins: { increment: 1 },
                totalScore: { increment: 120 },
            },
        });
        // 120 > 100 : le meilleur score est mis à jour sous garde.
        expect(h.db.skullKingRank.updateMany).toHaveBeenCalledWith({
            where: { guildId: "guild-1", userId: "u-alice", bestScore: { lt: 120 } },
            data: { bestScore: 120 },
        });

        vi.clearAllMocks();
        setupTransaction();
        h.db.skullKingMatch.findUnique.mockResolvedValue(null);
        h.db.skullKingMatch.create.mockResolvedValue({ id: "match-2" });
        h.db.skullKingRank.findMany.mockResolvedValue([
            { userId: "u-alice", bestScore: 200 },
            { userId: "u-bob", bestScore: 200 },
        ]);
        await recordFinishedMatch(fullRecord());
        expect(h.db.skullKingRank.createMany).not.toHaveBeenCalled();
        // Aucune garde bestScore déclenchée (120 < 200) : seuls les 2 incréments.
        expect(h.db.skullKingRank.updateMany).toHaveBeenCalledTimes(2);
    });

    it("un perdant humain voit son rang incrémenté sans victoire ; un bot n'est jamais classé", async () => {
        const record = fullRecord();
        record.winnerIds = ["bot-1"];
        record.players = record.players.map((player) => ({
            ...player,
            isWinner: player.isBot,
        }));
        await recordFinishedMatch(record);
        const ranks = h.db.skullKingRank.createMany.mock.calls[0][0].data;
        expect(ranks).toHaveLength(2);
        for (const row of ranks) expect(row.wins).toBe(0);
    });

    it("une panne DB est journalisée sans PII et n'interrompt jamais la fin de partie", async () => {
        h.db.skullKingMatch.findUnique.mockRejectedValueOnce(new Error("db down"));
        await expect(recordFinishedMatch(fullRecord())).resolves.toEqual({ persisted: false });
        expect(h.logger.error).toHaveBeenCalledWith(
            "[SkullKing] Persistance de la partie échouée",
            expect.objectContaining({ roomId: "SK-TEST", error: "db down" }),
        );
        const logged = JSON.stringify(h.logger.error.mock.calls);
        expect(logged).not.toContain("u-alice");
        expect(logged).not.toContain("Alice");
    });
});

describe("Skull King — lectures isolées, bornées et sans identité sensible", () => {
    it("classement : filtre guildId, borne ≤ 50, trie et ne renvoie ni userId ni guilde", async () => {
        h.db.skullKingRank.findMany.mockResolvedValueOnce([
            {
                userId: "snowflake-secret",
                guildId: "guild-1",
                userName: "Alice",
                userAvatar: "https://cdn/a.png",
                matches: 4,
                wins: 2,
                totalScore: 320,
                bestScore: 120,
                email: "alice@example.test",
            },
        ]);
        const result = await getGuildLeaderboard("  guild-1  ", 10);
        expect(h.db.skullKingRank.findMany).toHaveBeenCalledWith({
            where: { guildId: "guild-1" },
            orderBy: [
                { wins: "desc" },
                { bestScore: "desc" },
                { totalScore: "desc" },
                { userId: "asc" },
            ],
            take: 10,
            select: {
                userName: true,
                userAvatar: true,
                matches: true,
                wins: true,
                totalScore: true,
                bestScore: true,
            },
        });
        expect(result).toEqual([
            {
                rank: 1,
                userName: "Alice",
                userAvatar: "https://cdn/a.png",
                matches: 4,
                wins: 2,
                totalScore: 320,
                bestScore: 120,
            },
        ]);
        const serialized = JSON.stringify(result);
        expect(serialized).not.toContain("snowflake-secret");
        expect(serialized).not.toContain("guild-1");
        expect(serialized).not.toContain("alice@example.test");

        vi.clearAllMocks();
        await expect(getGuildLeaderboard("guild-1", 51)).resolves.toEqual([]);
        await expect(getGuildLeaderboard("", 10)).resolves.toEqual([]);
        expect(h.db.skullKingRank.findMany).not.toHaveBeenCalled();
    });

    it("historique d'un membre : isolation guildId + userId, borné, sans userId dans le DTO", async () => {
        h.db.skullKingScore.findMany.mockResolvedValueOnce([
            {
                userId: "user-1",
                score: 120,
                placement: 1,
                createdAt: new Date("2026-12-31T10:30:00.000Z"),
                match: {
                    endedAt: new Date("2026-12-31T10:30:00.000Z"),
                    playerCount: 3,
                    roundsPlayed: 2,
                    totalRounds: 3,
                },
            },
        ]);
        const result = await getMemberHistory("guild-1", "user-1", 5);
        expect(h.db.skullKingScore.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildId: "guild-1", userId: "user-1" },
                orderBy: [{ createdAt: "desc" }],
                take: 5,
            }),
        );
        expect(result).toEqual([
            {
                endedAt: "2026-12-31T10:30:00.000Z",
                score: 120,
                placement: 1,
                isWinner: true,
                playerCount: 3,
                roundsPlayed: 2,
                totalRounds: 3,
            },
        ]);
        expect(JSON.stringify(result)).not.toContain("user-1");

        vi.clearAllMocks();
        await expect(getMemberHistory("guild-1", "user-1", 21)).resolves.toEqual([]);
        await expect(getMemberHistory("guild-1", "", 5)).resolves.toEqual([]);
        await expect(getMemberHistory("", "user-1", 5)).resolves.toEqual([]);
        expect(h.db.skullKingScore.findMany).not.toHaveBeenCalled();
    });

    it("dernières parties : filtre guilde + FINISHED, borné, sans userId ni config", async () => {
        h.db.skullKingMatch.findMany.mockResolvedValueOnce([
            {
                guildId: "guild-1",
                endedAt: new Date("2026-12-31T10:30:00.000Z"),
                roundsPlayed: 2,
                totalRounds: 3,
                playerCount: 2,
                config: { includeAdvanced: false },
                players: [
                    {
                        userId: "user-1",
                        name: "Alice",
                        isBot: false,
                        finalScore: 120,
                        placement: 1,
                        isWinner: true,
                        left: false,
                    },
                    {
                        userId: null,
                        name: "Mousse",
                        isBot: true,
                        finalScore: 40,
                        placement: 2,
                        isWinner: false,
                        left: false,
                    },
                ],
            },
        ]);
        const result = await getRecentMatches("guild-1", 5);
        expect(h.db.skullKingMatch.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildId: "guild-1", status: "FINISHED" },
                orderBy: [{ endedAt: "desc" }, { id: "desc" }],
                take: 5,
            }),
        );
        expect(result).toEqual([
            {
                endedAt: "2026-12-31T10:30:00.000Z",
                roundsPlayed: 2,
                totalRounds: 3,
                playerCount: 2,
                winnerNames: ["Alice"],
                players: [
                    {
                        name: "Alice",
                        isBot: false,
                        score: 120,
                        placement: 1,
                        isWinner: true,
                        left: false,
                    },
                    {
                        name: "Mousse",
                        isBot: true,
                        score: 40,
                        placement: 2,
                        isWinner: false,
                        left: false,
                    },
                ],
            },
        ]);
        const serialized = JSON.stringify(result);
        expect(serialized).not.toContain("user-1");
        expect(serialized).not.toContain("guild-1");
        expect(serialized).not.toContain("includeAdvanced");

        vi.clearAllMocks();
        await expect(getRecentMatches("guild-1", 0)).resolves.toEqual([]);
        await expect(getRecentMatches("guild-1", 21)).resolves.toEqual([]);
        expect(h.db.skullKingMatch.findMany).not.toHaveBeenCalled();
    });

    it("une lecture en panne renvoie un tableau vide et journalise sans PII", async () => {
        h.db.skullKingRank.findMany.mockRejectedValueOnce(new Error("db read down"));
        h.db.skullKingScore.findMany.mockRejectedValueOnce(new Error("db read down"));
        h.db.skullKingMatch.findMany.mockRejectedValueOnce(new Error("db read down"));
        await expect(getGuildLeaderboard("guild-1")).resolves.toEqual([]);
        await expect(getMemberHistory("guild-1", "user-1")).resolves.toEqual([]);
        await expect(getRecentMatches("guild-1")).resolves.toEqual([]);
        expect(h.logger.error).toHaveBeenCalledTimes(3);
        const logged = JSON.stringify(h.logger.error.mock.calls);
        expect(logged).not.toContain("user-1");
        expect(logged).not.toContain("guild-1");
    });
});

describe("Skull King — purge et nettoyage des orphelins de guilde", () => {
    it("déclare les quatre tables cloisonnées avant SkullKingMatch (ordre FK) et les purge par les deux ids", async () => {
        const names = GUILD_SCOPED_TABLES.map((table) => table.name);
        for (const name of ["SkullKingRank", "SkullKingScore", "SkullKingMatchPlayer", "SkullKingMatch"]) {
            expect(names).toContain(name);
        }
        expect(names.indexOf("SkullKingScore")).toBeLessThan(names.indexOf("SkullKingMatch"));
        expect(names.indexOf("SkullKingMatchPlayer")).toBeLessThan(names.indexOf("SkullKingMatch"));

        const ids = ["cfg-1", "123456789012345678"];
        for (const name of ["SkullKingRank", "SkullKingScore", "SkullKingMatchPlayer", "SkullKingMatch"]) {
            const spec = GUILD_SCOPED_TABLES.find((table) => table.name === name)!;
            await spec.deleteForGuildIds(ids);
        }
        for (const key of [
            "skullKingRank",
            "skullKingScore",
            "skullKingMatchPlayer",
            "skullKingMatch",
        ] as const) {
            expect(h.db[key].deleteMany).toHaveBeenCalledWith({
                where: { guildId: { in: ids } },
            });
        }
        // Les orphelins sont comptés/supprimés pour les mêmes tables.
        for (const name of ["SkullKingRank", "SkullKingScore", "SkullKingMatchPlayer", "SkullKingMatch"]) {
            const spec = GUILD_SCOPED_TABLES.find((table) => table.name === name)!;
            expect(spec.countOrphans).toBeTypeOf("function");
            expect(spec.deleteOrphans).toBeTypeOf("function");
        }
    });
});

describe("Skull King — server action palmarès (auth, RBAC, Zod, guilde)", () => {
    it("refuse sans session, hors guilde, sans permission, module coupé ou jeu en maintenance", async () => {
        h.authMock.mockResolvedValueOnce(null);
        await expect(getSkullKingPalmares("guild-1")).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });
        expect(h.db.skullKingRank.findMany).not.toHaveBeenCalled();

        h.getUserContextMock.mockResolvedValueOnce({
            isAuthenticated: true,
            isMember: false,
            canViewMiniGames: true,
            isSuperAdmin: false,
        });
        await expect(getSkullKingPalmares("guild-1")).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });

        h.getUserContextMock.mockResolvedValueOnce({
            isAuthenticated: true,
            isMember: true,
            canViewMiniGames: false,
            isSuperAdmin: false,
        });
        await expect(getSkullKingPalmares("guild-1")).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });

        h.isModuleEnabledMock.mockResolvedValueOnce(false);
        await expect(getSkullKingPalmares("guild-1")).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });

        h.availabilityMock.mockResolvedValueOnce({ isEnabled: false, message: "Maintenance" });
        await expect(getSkullKingPalmares("guild-1")).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });
        expect(h.db.skullKingRank.findMany).not.toHaveBeenCalled();
        expect(h.db.skullKingScore.findMany).not.toHaveBeenCalled();
        expect(h.db.skullKingMatch.findMany).not.toHaveBeenCalled();
    });

    it("valide l'entrée Zod (guildId vide/trop long, limite hors bornes) avant auth", async () => {
        await expect(getSkullKingPalmares("")).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });
        await expect(getSkullKingPalmares("g".repeat(81))).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });
        await expect(getSkullKingPalmares("guild-1", 0)).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });
        await expect(getSkullKingPalmares("guild-1", 21)).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });
        expect(h.authMock).not.toHaveBeenCalled();
    });

    it("lit la guilde demandée et l'historique de la session uniquement, sans fuite cross-guilde", async () => {
        h.db.skullKingRank.findMany.mockResolvedValueOnce([]);
        h.db.skullKingScore.findMany.mockResolvedValueOnce([]);
        h.db.skullKingMatch.findMany.mockResolvedValueOnce([]);

        const result = await getSkullKingPalmares("  guild-alpha  ", 5);
        expect(result).toEqual({ leaderboard: [], recentMatches: [], myHistory: [] });
        expect(h.db.skullKingRank.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { guildId: "guild-alpha" }, take: 10 }),
        );
        expect(h.db.skullKingScore.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildId: "guild-alpha", userId: "user-session" },
                take: 5,
            }),
        );
        expect(h.db.skullKingMatch.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildId: "guild-alpha", status: "FINISHED" },
                take: 5,
            }),
        );
    });

    it("une panne d'auth ou de lecture renvoie un palmarès vide sans lever", async () => {
        h.authMock.mockRejectedValueOnce(new Error("auth down"));
        await expect(getSkullKingPalmares("guild-1")).resolves.toEqual({
            leaderboard: [],
            recentMatches: [],
            myHistory: [],
        });
        expect(h.logger.error).toHaveBeenCalled();
    });

    it("expose les gardes statiques (use server, auth, contexte, permission, Zod strict)", () => {
        const action = codeOnly(read("src/server/actions/skull-king-stats-actions.ts"));
        expect(action).toContain('"use server"');
        expect(action).toContain("auth()");
        expect(action).toContain("getUserContext");
        expect(action).toContain("canViewMiniGames");
        expect(action).toContain("isModuleEnabled");
        expect(action).toContain("getMiniGameAvailability");
        expect(action).toContain("session.user.id");
        expect(action).toContain(".strict()");
        expect(action).not.toContain("console.log");
    });
});

describe("Skull King — intégration salon et palmarès UI", () => {
    it("appelle le hook une seule fois à GAME_END, avec un résumé public, et ne retente pas", async () => {
        const hook = vi.fn();
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-PERSIST",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("persist-game"),
            botDelayMs: 0,
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            onMatchFinished: hook,
        });
        try {
            room.addBot("user-1", "mousse");
            room.start("user-1");
            let guard = 0;
            const nextTick = () => new Promise((resolveTick) => setTimeout(resolveTick, 0));
            while (room.getGameState()?.phase !== "GAME_END" && guard < 2000) {
                guard += 1;
                const state = room.getGameState();
                if (!state) break;
                const hostPlayer = state.players.find((player) => player.id === "user-1")!;
                if (state.phase === "BIDDING") {
                    if (!hostPlayer.bidSubmitted) {
                        const bidAction = getLegalActions(state, "user-1").find(
                            (action) => action.type === "SUBMIT_BID",
                        );
                        const bid = bidAction?.type === "SUBMIT_BID" ? bidAction.bid : 0;
                        room.handleBid("user-1", {
                            value: bid,
                            actionId: `bid-${state.version}`,
                            expectedVersion: state.version,
                        });
                    } else {
                        await nextTick();
                    }
                } else if (state.phase === "TRICK_PLAY" && state.turnSeat === hostPlayer.seat) {
                    const play = getLegalActions(state, "user-1").find(
                        (action): action is Extract<SkullKingAction, { type: "PLAY_CARD" }> =>
                            action.type === "PLAY_CARD",
                    );
                    if (!play) {
                        await nextTick();
                    } else {
                        room.handlePlayCard("user-1", {
                            cardId: play.cardId,
                            ...(play.tigress !== undefined ? { tigress: play.tigress } : {}),
                            ...(play.zeroFourteen !== undefined
                                ? { zeroFourteen: play.zeroFourteen }
                                : {}),
                            ...(play.wildSuit !== undefined ? { wildSuit: play.wildSuit } : {}),
                            actionId: `play-${state.version}`,
                            expectedVersion: state.version,
                        });
                    }
                } else if (state.phase === "ABILITY_PENDING") {
                    const prompt = state.pendingAbility;
                    if (prompt && prompt.playerId === hostPlayer.seat) {
                        const actions = getLegalActions(state, "user-1");
                        const action = actions.find((entry) => entry.type === "ABILITY_SKIP") ?? actions[0];
                        if (action?.type === "ABILITY_SKIP") {
                            room.handleAbility("user-1", {
                                kind: "skip",
                                actionId: `ability-${state.version}`,
                                expectedVersion: state.version,
                            });
                        }
                    } else {
                        await nextTick();
                    }
                } else if (state.phase === "ROUND_SCORING") {
                    room.handleContinueRound("user-1", {
                        actionId: `continue-${state.version}`,
                        expectedVersion: state.version,
                    });
                } else {
                    await nextTick();
                }
            }
            expect(guard).toBeLessThan(2000);
            expect(room.getGameState()?.phase).toBe("GAME_END");
            expect(hook).toHaveBeenCalledTimes(1);
            const record = hook.mock.calls[0][0] as SkullKingMatchRecord;
            expect(record.guildId).toBe("guild-1");
            expect(record.roomId).toBe("SK-PERSIST");
            expect(record.matchKey).toMatch(/^SK-PERSIST:/);
            expect(record.status).toBe("FINISHED");
            expect(record.players).toHaveLength(2);
            expect(record.players.some((player) => player.isBot)).toBe(true);
            expect(record.players.some((player) => !player.isBot && player.userId === "user-1")).toBe(
                true,
            );
            expect(record.roundsPlayed).toBeGreaterThan(0);
            expect(JSON.stringify(record)).not.toMatch(/"hand"|"drawPile"|"cardId"/);

            // Un rappel explicite (double notification) ne duplique rien.
            (room as any).notifyMatchFinished(room.getGameState());
            expect(hook).toHaveBeenCalledTimes(1);

            // Le rematch prépare une nouvelle clé de partie distincte.
            room.rematch("user-1");
            room.start("user-1");
            expect((room as any).currentMatchKey).not.toBe(record.matchKey);
            expect((room as any).matchFinishedNotified).toBe(false);
        } finally {
            room.destroy();
        }
    });

    it("un hook qui lève ou rejette est avalé et journalisé sans casser la fin de partie", async () => {
        const throwing = vi.fn(() => {
            throw new Error("sync db down");
        });
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-ERR",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            onMatchFinished: throwing,
        });
        try {
            (room as any).currentMatchKey = "SK-ERR:match-1";
            (room as any).matchStartedAt = 1_000;
            const state = makeFinalState();
            expect(() => (room as any).notifyMatchFinished(state)).not.toThrow();
            expect(throwing).toHaveBeenCalledTimes(1);
            expect(h.logger.error).toHaveBeenCalledWith(
                "[SkullKing] Persistance de fin de partie échouée",
                expect.objectContaining({ roomId: "SK-ERR", error: "sync db down" }),
            );
            (room as any).notifyMatchFinished(state);
            expect(throwing).toHaveBeenCalledTimes(1);
        } finally {
            room.destroy();
        }

        vi.clearAllMocks();
        const rejecting = vi.fn(() => Promise.reject(new Error("async db down")));
        const room2 = new SkullKingRoom(makeIo(), {
            id: "SK-ERR2",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            onMatchFinished: rejecting,
        });
        try {
            (room2 as any).currentMatchKey = "SK-ERR2:match-1";
            (room2 as any).matchStartedAt = 1_000;
            (room2 as any).notifyMatchFinished(makeFinalState());
            await Promise.resolve();
            await Promise.resolve();
            expect(rejecting).toHaveBeenCalledTimes(1);
            expect(h.logger.error).toHaveBeenCalledWith(
                "[SkullKing] Persistance de fin de partie échouée",
                expect.objectContaining({ roomId: "SK-ERR2", error: "async db down" }),
            );
        } finally {
            room2.destroy();
        }
    });

    it("le palmarès s'affiche en SSR avec les données fournies, sans identité sensible", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingPalmaresSection, {
                guildId: "guild-1",
                initialData: {
                    leaderboard: [
                        {
                            rank: 1,
                            userName: "Alice",
                            userAvatar: null,
                            matches: 4,
                            wins: 2,
                            totalScore: 320,
                            bestScore: 120,
                        },
                    ],
                    recentMatches: [
                        {
                            endedAt: "2026-12-31T10:30:00.000Z",
                            roundsPlayed: 2,
                            totalRounds: 3,
                            playerCount: 2,
                            winnerNames: ["Alice"],
                            players: [
                                {
                                    name: "Alice",
                                    isBot: false,
                                    score: 120,
                                    placement: 1,
                                    isWinner: true,
                                    left: false,
                                },
                                {
                                    name: "Mousse",
                                    isBot: true,
                                    score: 40,
                                    placement: 2,
                                    isWinner: false,
                                    left: false,
                                },
                            ],
                        },
                    ],
                    myHistory: [
                        {
                            endedAt: "2026-12-31T10:30:00.000Z",
                            score: 120,
                            placement: 1,
                            isWinner: true,
                            playerCount: 2,
                            roundsPlayed: 2,
                            totalRounds: 3,
                        },
                    ],
                },
            }),
        );
        expect(html).toContain("Palmarès de guilde");
        expect(html).toContain("Le tableau des Corsaires");
        expect(html).toContain("Classement");
        expect(html).toContain("Alice");
        expect(html).toContain("2 victoires");
        expect(html).toContain("Dernières parties");
        expect(html).toContain("Mon historique");
        expect(html).toContain("Mousse (bot)");
        expect(html).not.toContain("guild-1");
        expect(html).not.toContain("userId");
        expect(html).toContain('aria-expanded="true"');
    });

    it("le palmarès replié n'appelle pas la DB au rendu et reste accessible au clavier", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingPalmaresSection, { guildId: "guild-1" }),
        );
        expect(html).toContain("Voir le palmarès");
        expect(html).toContain('aria-expanded="false"');
        expect(html).toContain('aria-controls=');
        expect(html).toContain("Palmarès de guilde");
        expect(html).not.toContain("Dernières parties");
        expect(html).not.toContain("Aucune partie terminée");
    });

    it("le navigateur de salons n'affiche le palmarès que si la guilde est fournie", () => {
        const baseProps = {
            roomList: [],
            activeRoom: null,
            connected: true,
            busy: false,
            draftConfig: {
                includeAdvanced: false,
                includeExtension: false,
                scoringMode: "classic" as const,
                cannonball: false,
                piratePowers: false,
            },
            presetId: "classique" as const,
            onPresetSelect: () => undefined,
            onDraftConfigChange: () => undefined,
            onCreate: () => undefined,
            onJoin: () => undefined,
            onList: () => undefined,
        };
        const withGuild = renderToStaticMarkup(
            React.createElement(SkullKingRoomBrowser, { ...baseProps, guildId: "guild-1" }),
        );
        expect(withGuild).toContain("Voir le palmarès");
        const withoutGuild = renderToStaticMarkup(
            React.createElement(SkullKingRoomBrowser, baseProps),
        );
        expect(withoutGuild).not.toContain("Voir le palmarès");
    });
});
