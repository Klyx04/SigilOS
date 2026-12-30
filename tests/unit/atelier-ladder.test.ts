import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const h = vi.hoisted(() => ({
    authMock: vi.fn(),
    getUserContextMock: vi.fn(),
    isModuleEnabledMock: vi.fn(),
    availabilityMock: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    db: {
        atelierRank: {
            findMany: vi.fn(),
            createMany: vi.fn(),
            updateMany: vi.fn(),
        },
        atelierScore: {
            createMany: vi.fn(),
            groupBy: vi.fn(),
        },
        userProfile: { findMany: vi.fn() },
        $transaction: vi.fn(),
    },
}));

vi.mock("@/lib/prisma", () => ({ db: h.db }));
vi.mock("@/lib/logger", () => ({ logger: h.logger }));
vi.mock("@/auth", () => ({ auth: h.authMock }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: h.getUserContextMock }));
vi.mock("@/server/actions/module-actions", () => ({ isModuleEnabled: h.isModuleEnabledMock }));
vi.mock("@/server/games/mini-games-status", () => ({
    getMiniGameAvailability: h.availabilityMock,
    MINI_GAME_IDS: { GUESSER: "guesser", BOMB: "bomb", ATELIER: "atelier" },
}));

import { getAtelierLadder } from "@/server/actions/atelier-actions";
import { isRankedAtelierMatch } from "@/server/games/SigilAtelier/atelier-logic";
import {
    normalizeAtelierScores,
    persistAtelierGameScores,
} from "@/server/games/SigilAtelier/atelier-scores";
import { RecipeRoom } from "@/server/games/SigilAtelier/RecipeRoom";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function makeRoomWithPlayers(
    players: Array<{ userId: string; userName: string; userAvatar?: string; score: number }>,
) {
    const emit = vi.fn();
    const io = { to: () => ({ emit }) } as any;
    const room = new RecipeRoom(io, { id: "ATL-LADDER", guildId: "guild-1" });
    (room as any).players = players.map((player, index) => ({
        id: `socket-${index}`,
        userId: player.userId,
        userName: player.userName,
        userAvatar: player.userAvatar,
        score: player.score,
        isConnected: true,
        isReady: true,
        hasAnswered: false,
        lastAnswer: null,
    }));
    (room as any).state = "ROUND_END";
    (room as any).currentGameId = "game-opaque-1";
    return { room, emit };
}

beforeEach(() => {
    vi.clearAllMocks();
    h.authMock.mockResolvedValue({ user: { id: "user-session" } });
    h.getUserContextMock.mockResolvedValue({
        isAuthenticated: true,
        isMember: true,
        canViewMiniGames: true,
        isSuperAdmin: false,
    });
    h.isModuleEnabledMock.mockResolvedValue(true);
    h.availabilityMock.mockResolvedValue({ isEnabled: true, message: "" });
    h.db.atelierRank.findMany.mockResolvedValue([]);
    h.db.atelierRank.createMany.mockResolvedValue({ count: 0 });
    h.db.atelierRank.updateMany.mockResolvedValue({ count: 1 });
    h.db.atelierScore.createMany.mockResolvedValue({ count: 0 });
    h.db.atelierScore.groupBy.mockResolvedValue([]);
    h.db.userProfile.findMany.mockImplementation(async ({ where }: any) => {
        const ids: string[] = where?.userId?.in ?? [];
        return ids.map((userId) => ({
            userId,
            pseudoDofus: null,
            discordNickname: null,
            user: { name: null, image: null },
        }));
    });
    h.db.$transaction.mockImplementation(async (operations: unknown[]) => operations);
});

describe("Atelier — schéma Prisma et migration additive", () => {
    it("déclare AtelierRank (unique guildId+userId) et AtelierScore (idempotence par partie)", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).toMatch(/model AtelierRank \{[\s\S]*?@@unique\(\[guildId, userId\]\)/);
        expect(schema).toMatch(/model AtelierRank \{[\s\S]*?@@index\(\[guildId, bestScore\]\)/);
        expect(schema).toMatch(
            /model AtelierScore \{[\s\S]*?gameId\s+String[\s\S]*?@@unique\(\[guildId, gameId, userId\]\)/,
        );
        expect(schema).toMatch(/model AtelierScore \{[\s\S]*?@@index\(\[guildId, createdAt\]\)/);
        expect(schema).toMatch(/model AtelierScore \{[\s\S]*?@@index\(\[guildId, score\]\)/);
    });

    it("écrit une migration manuelle additive et idempotente, sans DROP", () => {
        const migration =
            "prisma/migrations/20271230150000_add_atelier_ladder/migration.sql";
        const sql = read(migration);
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS "AtelierRank"');
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS "AtelierScore"');
        expect(sql).toContain(
            'CREATE UNIQUE INDEX IF NOT EXISTS "AtelierRank_guildId_userId_key" ON "AtelierRank"("guildId", "userId")',
        );
        expect(sql).toContain(
            'CREATE UNIQUE INDEX IF NOT EXISTS "AtelierScore_guildId_gameId_userId_key" ON "AtelierScore"("guildId", "gameId", "userId")',
        );
        expect(sql).toContain(
            'CREATE INDEX IF NOT EXISTS "AtelierScore_guildId_createdAt_idx" ON "AtelierScore"("guildId", "createdAt")',
        );
        expect(sql).not.toMatch(/\bDROP\b/i);
    });
});

describe("Atelier — getAtelierLadder : gardes, isolation et DTO", () => {
    it("refuse un visiteur non authentifié sans lire la DB", async () => {
        h.authMock.mockResolvedValue(null);
        await expect(getAtelierLadder("guild-1")).resolves.toEqual([]);
        expect(h.db.atelierRank.findMany).not.toHaveBeenCalled();
    });

    it("refuse un membre sans accès mini-jeux, module coupé ou Atelier en maintenance", async () => {
        h.getUserContextMock.mockResolvedValueOnce({
            isAuthenticated: true,
            isMember: true,
            canViewMiniGames: false,
        });
        await expect(getAtelierLadder("guild-1")).resolves.toEqual([]);

        h.isModuleEnabledMock.mockResolvedValueOnce(false);
        await expect(getAtelierLadder("guild-1")).resolves.toEqual([]);

        h.availabilityMock.mockResolvedValueOnce({ isEnabled: false, message: "Maintenance" });
        await expect(getAtelierLadder("guild-1")).resolves.toEqual([]);

        expect(h.db.atelierRank.findMany).not.toHaveBeenCalled();
    });

    it("borne l'entrée Zod (guildId vide ou trop long refusé)", async () => {
        await expect(getAtelierLadder("")).resolves.toEqual([]);
        await expect(getAtelierLadder("g".repeat(81))).resolves.toEqual([]);
        expect(h.authMock).not.toHaveBeenCalled();
        expect(h.db.atelierRank.findMany).not.toHaveBeenCalled();
    });

    it("isole par guilde, trie (bestScore desc, updatedAt asc, userId asc) et borne à 10", async () => {
        const ranks = Array.from({ length: 10 }, (_, index) => ({
            userName: `Joueur ${index + 1}`,
            bestScore: 12500 - index * 500,
            userId: `secret-user-${index}`,
            userAvatar: "https://cdn.example/avatars/snowflake.png",
            email: `joueur${index}@example.test`,
        }));
        h.db.atelierRank.findMany.mockResolvedValueOnce(ranks);

        const result = await getAtelierLadder("  guild-alpha  ", "all_time");

        expect(h.db.atelierRank.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildId: "guild-alpha" },
                orderBy: [
                    { bestScore: "desc" },
                    { updatedAt: "asc" },
                    { userId: "asc" },
                ],
                take: 10,
                select: { userId: true, userName: true, bestScore: true },
            }),
        );
        expect(h.db.userProfile.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    status: "ACTIVE",
                    userId: { in: ranks.map((rank) => rank.userId) },
                    guild: { discordGuildId: "guild-alpha" },
                },
            }),
        );
        expect(result).toHaveLength(10);
        expect(result[0]).toEqual({
            rank: 1,
            userName: "Joueur 1",
            userAvatar: null,
            bestScore: 12500,
        });
        expect(result[9]).toEqual({
            rank: 10,
            userName: "Joueur 10",
            userAvatar: null,
            bestScore: 8000,
        });
    });

    it("filtre les membres partis (ACTIVE de la guilde uniquement) et garde le tri", async () => {
        h.db.atelierRank.findMany.mockResolvedValueOnce([
            { userId: "gone-1", userName: "Parti", bestScore: 9000 },
            { userId: "active-1", userName: "Ancien nom", bestScore: 5000 },
            { userId: "gone-2", userName: "Parti 2", bestScore: 4000 },
            { userId: "active-2", userName: "Bob", bestScore: 3000 },
        ]);
        h.db.userProfile.findMany.mockResolvedValueOnce([
            {
                userId: "active-1",
                pseudoDofus: "Alice",
                discordNickname: "Alice-Discord",
                user: { name: "Compte", image: "https://media.example/avatars/alice.webp" },
            },
            {
                userId: "active-2",
                pseudoDofus: null,
                discordNickname: null,
                user: { name: "Bob actuel", image: null },
            },
        ]);

        const result = await getAtelierLadder("guild-1", "all_time");
        expect(result).toEqual([
            {
                rank: 1,
                userName: "Alice",
                userAvatar: "https://media.example/avatars/alice.webp",
                bestScore: 5000,
            },
            { rank: 2, userName: "Bob actuel", userAvatar: null, bestScore: 3000 },
        ]);
        expect(JSON.stringify(result)).not.toContain("gone-1");
        expect(JSON.stringify(result)).not.toContain("Parti");
    });

    it("ne fuit aucune identité sensible dans le DTO (ni userId, ni snowflake, ni email, ni guildId)", async () => {
        h.db.atelierRank.findMany.mockResolvedValueOnce([
            {
                userId: "123456789012345678",
                userName: "Ancien pseudo",
                bestScore: 500,
                userAvatar: "https://cdn.discordapp.com/avatars/123456789012345678/hash.png",
                email: "alice@example.test",
                guildId: "guild-1",
            },
        ]);
        h.db.userProfile.findMany.mockResolvedValueOnce([
            {
                userId: "123456789012345678",
                pseudoDofus: "Alice",
                discordNickname: null,
                user: { name: "Alice", image: "https://media.example/avatars/alice.webp" },
            },
        ]);
        const result = await getAtelierLadder("guild-1", "all_time");
        expect(result).toEqual([
            {
                rank: 1,
                userName: "Alice",
                userAvatar: "https://media.example/avatars/alice.webp",
                bestScore: 500,
            },
        ]);
        for (const entry of result) {
            expect(Object.keys(entry).sort()).toEqual(["bestScore", "rank", "userAvatar", "userName"]);
        }
        const serialized = JSON.stringify(result);
        expect(serialized).not.toContain("123456789012345678");
        expect(serialized).not.toContain("alice@example.test");
        expect(serialized).not.toContain("cdn.discordapp.com");
        expect(serialized).not.toContain("guild-1");
        expect(serialized).not.toContain("userId");
    });

    it("mensuel : déduplique par membre, filtre les partis, trie par score desc puis userId asc, sans fuite", async () => {
        h.db.atelierScore.groupBy.mockResolvedValueOnce([
            { userId: "u-b", userName: "Bob", _max: { score: 50 } },
            { userId: "u-a", userName: "Alice", _max: { score: 50 } },
            { userId: "u-c", userName: "Carl", _max: { score: 10 } },
            { userId: "u-a", userName: "Alice renommée", _max: { score: 20 } },
            { userId: "u-gone", userName: "Parti", _max: { score: 999 } },
        ]);
        h.db.userProfile.findMany.mockResolvedValueOnce([
            { userId: "u-a", pseudoDofus: "Alice", discordNickname: null, user: { name: null, image: null } },
            { userId: "u-b", pseudoDofus: "Bob", discordNickname: null, user: { name: null, image: null } },
            { userId: "u-c", pseudoDofus: "Carl", discordNickname: null, user: { name: null, image: null } },
        ]);
        const result = await getAtelierLadder("guild-1", "month");
        expect(result).toEqual([
            { rank: 1, userName: "Alice", userAvatar: null, bestScore: 50 },
            { rank: 2, userName: "Bob", userAvatar: null, bestScore: 50 },
            { rank: 3, userName: "Carl", userAvatar: null, bestScore: 10 },
        ]);
        expect(h.db.atelierScore.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                by: ["userId", "userName"],
                where: expect.objectContaining({ guildId: "guild-1" }),
                _max: { score: true },
            }),
        );
        expect(JSON.stringify(result)).not.toMatch(/u-[abc]|u-gone|userId/);
    });

    it("renvoie un tableau vide et journalise si la DB échoue", async () => {
        h.db.atelierRank.findMany.mockRejectedValueOnce(new Error("db down"));
        await expect(getAtelierLadder("guild-1")).resolves.toEqual([]);
        expect(h.logger.error).toHaveBeenCalled();
    });
});

describe("Atelier — persistance de fin de partie", () => {
    it("classe uniquement les parties à 2 humains ou plus", () => {
        expect(isRankedAtelierMatch(0)).toBe(false);
        expect(isRankedAtelierMatch(1)).toBe(false);
        expect(isRankedAtelierMatch(2)).toBe(true);
        expect(isRankedAtelierMatch(8)).toBe(true);
        expect(isRankedAtelierMatch(Number.NaN)).toBe(false);
    });

    it("normalise les scores (bornés, pseudo par défaut, déduplique par userId)", () => {
        const rows = normalizeAtelierScores([
            { userId: " u1 ", userName: " Alice ", score: 500 },
            { userId: "u1", userName: "Alice bis", score: 900 },
            { userId: "", userName: "Fantôme", score: 999 },
            { userId: "u2", userName: "", score: -50 },
            { userId: "u3", userName: "Bob", score: 12_345_678.9 },
        ]);
        expect(rows).toEqual([
            { userId: "u1", userName: "Alice bis", userAvatar: null, score: 900 },
            { userId: "u2", userName: "Membre", userAvatar: null, score: 0 },
            { userId: "u3", userName: "Bob", userAvatar: null, score: 10_000_000 },
        ]);
    });

    it("écrit les scores en un createMany idempotent et les rangs en une transaction", async () => {
        h.db.atelierScore.createMany.mockResolvedValueOnce({ count: 2 });
        const result = await persistAtelierGameScores({
            guildId: "guild-1",
            gameId: "game-42",
            players: [
                { userId: "u1", userName: "Alice", userAvatar: "a.png", score: 1200 },
                { userId: "u2", userName: "Bob", score: 800 },
            ],
        });

        expect(result).toEqual({ persisted: 2 });
        expect(h.db.atelierScore.createMany).toHaveBeenCalledTimes(1);
        expect(h.db.atelierScore.createMany).toHaveBeenCalledWith({
            data: [
                {
                    guildId: "guild-1",
                    gameId: "game-42",
                    userId: "u1",
                    userName: "Alice",
                    userAvatar: "a.png",
                    score: 1200,
                },
                {
                    guildId: "guild-1",
                    gameId: "game-42",
                    userId: "u2",
                    userName: "Bob",
                    userAvatar: null,
                    score: 800,
                },
            ],
            skipDuplicates: true,
        });
        expect(h.db.atelierRank.findMany).toHaveBeenCalledTimes(1);
        expect(h.db.atelierRank.findMany).toHaveBeenCalledWith({
            where: { guildId: "guild-1", userId: { in: ["u1", "u2"] } },
            select: { userId: true, bestScore: true },
        });
        expect(h.db.atelierRank.createMany).toHaveBeenCalledTimes(1);
        expect(h.db.atelierRank.createMany).toHaveBeenCalledWith({
            data: [
                expect.objectContaining({
                    guildId: "guild-1",
                    userId: "u1",
                    bestScore: 1200,
                    totalPoints: 1200,
                    gamesPlayed: 1,
                }),
                expect.objectContaining({
                    guildId: "guild-1",
                    userId: "u2",
                    bestScore: 800,
                    totalPoints: 800,
                    gamesPlayed: 1,
                }),
            ],
        });
        expect(h.db.$transaction).toHaveBeenCalledTimes(1);
    });

    it("met à jour un rang existant avec garde d'état sur bestScore", async () => {
        h.db.atelierScore.createMany.mockResolvedValueOnce({ count: 2 });
        h.db.atelierRank.findMany.mockResolvedValueOnce([
            { userId: "u1", bestScore: 1000 },
            { userId: "u2", bestScore: 5000 },
        ]);
        await persistAtelierGameScores({
            guildId: "guild-1",
            gameId: "game-43",
            players: [
                { userId: "u1", userName: "Alice", score: 1500 },
                { userId: "u2", userName: "Bob", score: 700 },
            ],
        });

        expect(h.db.atelierRank.createMany).not.toHaveBeenCalled();
        expect(h.db.atelierRank.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { guildId: "guild-1", userId: "u1" },
                data: expect.objectContaining({
                    totalPoints: { increment: 1500 },
                    gamesPlayed: { increment: 1 },
                }),
            }),
        );
        expect(h.db.atelierRank.updateMany).toHaveBeenCalledWith({
            where: { guildId: "guild-1", userId: "u1", bestScore: { lt: 1500 } },
            data: { bestScore: 1500 },
        });
        // Bob (700 < 5000) ne déclenche aucune seconde mise à jour de bestScore.
        expect(h.db.atelierRank.updateMany).toHaveBeenCalledTimes(3);
        expect(h.db.$transaction).toHaveBeenCalledTimes(1);
    });

    it("idempotence par partie : un rejeu du même gameId n'incrémente plus les rangs", async () => {
        h.db.atelierScore.createMany.mockResolvedValueOnce({ count: 0 });
        const result = await persistAtelierGameScores({
            guildId: "guild-1",
            gameId: "game-42",
            players: [{ userId: "u1", userName: "Alice", score: 1200 }],
        });
        expect(result).toEqual({ persisted: 0 });
        expect(h.db.atelierRank.findMany).not.toHaveBeenCalled();
        expect(h.db.$transaction).not.toHaveBeenCalled();
    });

    it("une panne DB est journalisée sans lever", async () => {
        h.db.atelierScore.createMany.mockRejectedValueOnce(new Error("db down"));
        await expect(
            persistAtelierGameScores({
                guildId: "guild-1",
                gameId: "game-44",
                players: [{ userId: "u1", userName: "Alice", score: 1200 }],
            }),
        ).resolves.toEqual({ persisted: 0 });
        expect(h.logger.error).toHaveBeenCalledWith(
            "[Atelier] Persistance du classement échouée",
            expect.objectContaining({ guildId: "guild-1", gameId: "game-44" }),
        );
    });

    it("fin de partie classée : émet, persiste les identités/scores serveur, puis ignore un double endGame", async () => {
        h.db.atelierScore.createMany.mockResolvedValue({ count: 2 });
        const { room, emit } = makeRoomWithPlayers([
            { userId: "u1", userName: "Alice", score: 1500 },
            { userId: "u2", userName: "Bob", score: 700 },
        ]);
        (room as any).endGame();

        expect(room.getState()).toBe("FINISHED");
        expect(emit).toHaveBeenCalledWith(
            "atelier:game:end",
            expect.objectContaining({
                winner: { userId: "u1", userName: "Alice", score: 1500 },
            }),
        );
        await vi.waitFor(() => expect(h.db.atelierScore.createMany).toHaveBeenCalledTimes(1));
        expect(h.db.atelierScore.createMany).toHaveBeenCalledWith(
            expect.objectContaining({
                data: [
                    expect.objectContaining({ userId: "u1", score: 1500, gameId: "game-opaque-1" }),
                    expect.objectContaining({ userId: "u2", score: 700, gameId: "game-opaque-1" }),
                ],
                skipDuplicates: true,
            }),
        );

        (room as any).endGame();
        await Promise.resolve();
        expect(h.db.atelierScore.createMany).toHaveBeenCalledTimes(1);
    });

    it("partie solo (1 humain) : jamais persistée", async () => {
        const { room } = makeRoomWithPlayers([
            { userId: "u-solo", userName: "Solo", score: 2500 },
        ]);
        (room as any).endGame();
        await Promise.resolve();
        await Promise.resolve();
        expect(h.db.atelierScore.createMany).not.toHaveBeenCalled();
        expect(h.db.atelierRank.findMany).not.toHaveBeenCalled();
    });

    it("échec DB en fin de partie : la partie se termine et émet quand même", async () => {
        h.db.atelierScore.createMany.mockRejectedValue(new Error("db down"));
        const { room, emit } = makeRoomWithPlayers([
            { userId: "u1", userName: "Alice", score: 1500 },
            { userId: "u2", userName: "Bob", score: 700 },
        ]);
        expect(() => (room as any).endGame()).not.toThrow();
        expect(room.getState()).toBe("FINISHED");
        expect(emit).toHaveBeenCalledWith("atelier:game:end", expect.anything());
        await vi.waitFor(() => expect(h.logger.error).toHaveBeenCalled());
    });
});

describe("Atelier — Panthéon branché et DA Gouache", () => {
    it("expose l'onglet Atelier dans le Panthéon, branché sur getAtelierLadder", () => {
        const arena = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        const registry = codeOnly(read("src/lib/games/arena-registry.ts"));
        const card = codeOnly(read("src/components/games/arena/ArenaGameCard.tsx"));
        expect(arena).toContain("getAtelierLadder");
        expect(arena).toContain("ARENA_GAMES");
        expect(arena).toContain("ArenaGameIcon");
        expect(registry).toContain(
            'export type ArenaGameId = "guesser" | "bomb" | "atelier" | "skullking"',
        );
        expect(registry).toContain('ladderLabel: "Atelier"');
        expect(registry).toContain('tutorialGameId: "atelier"');
        expect(registry).toContain("première partie classée (2 joueurs ou plus)");
        expect(card).toContain("Hammer");
    });

    it("réutilise les classes Panthéon tokenées (--da-*), sans couleur en dur", () => {
        const css = read("src/app/da-wakfu.css");
        const block = css.slice(
            css.indexOf("MINI-JEUX — L'ARÈNE DES SIGILS"),
            css.indexOf("L'ATELIER DE KERUBIM"),
        );
        expect(block).toContain(".da-minijeux-arena-tab");
        expect(block).toContain(".da-minijeux-arena-ladder-row");
        expect(block).toContain("var(--da-");
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    });

    it("le câblage page mini-jeux → MapViewer reste intact", () => {
        const page = codeOnly(read("src/app/dashboard/[guildId]/mini-jeux/page.tsx"));
        expect(page).toContain("getMiniGamesStatus");
        expect(page).toContain("initialLadder");
        expect(page).toContain("MapViewer");
        expect(page).toContain("gameStatuses");
    });

    it("aucune server action d'écriture de score Atelier ni de score client", () => {
        const actions = codeOnly(read("src/server/actions/atelier-actions.ts"));
        expect(actions).not.toContain("submitAtelierScore");
        expect(actions).not.toContain("persistAtelierGameScores");
        const room = codeOnly(read("src/server/games/SigilAtelier/RecipeRoom.ts"));
        expect(room).toContain("persistAtelierGameScores");
        expect(room).toContain("computeAtelierScore");
        expect(room).toContain("currentGameId");
    });
});
