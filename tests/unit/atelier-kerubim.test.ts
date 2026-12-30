import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const h = vi.hoisted(() => ({
    userProfileFindFirst: vi.fn(),
    gameItemFindMany: vi.fn(),
    miniGameStatusFindUnique: vi.fn(),
    rateLimitMock: vi.fn(),
    authMock: vi.fn(),
    getUserContextMock: vi.fn(),
    isModuleEnabledMock: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({
    db: {
        userProfile: { findFirst: h.userProfileFindFirst },
        gameItem: { findMany: h.gameItemFindMany },
        miniGameStatus: { findUnique: h.miniGameStatusFindUnique },
    },
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: h.rateLimitMock }));
vi.mock("@/lib/logger", () => ({ logger: h.logger }));
vi.mock("@/auth", () => ({ auth: h.authMock }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: h.getUserContextMock }));
vi.mock("@/server/actions/module-actions", () => ({ isModuleEnabled: h.isModuleEnabledMock }));
vi.mock("@/lib/ressources/item-icon-url", () => {
    const fallback = "/assets/dofus/game-icons/dofus.png";
    return {
        FALLBACK_ITEM_ICON_URL: fallback,
        resolveLocalItemIconUrl: (
            ankamaId: number,
            _updatedAt?: Date | string | null,
            hasLocalIcon?: (id: number) => boolean,
        ) => {
            if (!Number.isInteger(ankamaId) || ankamaId <= 0) return fallback;
            if (hasLocalIcon && !hasLocalIcon(ankamaId)) return fallback;
            return `/uploads/assets-dofus/items/${ankamaId}.webp`;
        },
    };
});

import { resolveGameIdentity } from "@/server/games/game-identity";
import {
    ATELIER_REVEAL_MS,
    buildAtelierPublicRound,
    computeAtelierScore,
    createAtelierRound,
} from "@/server/games/SigilAtelier/atelier-logic";
import {
    buildAtelierCatalog,
    loadAtelierCatalog,
    resetAtelierCatalogCache,
    type AtelierRecipeDbRow,
} from "@/server/games/SigilAtelier/atelier-catalog";
import {
    AtelierAnswerSchema,
    AtelierJoinSchema,
    AtelierSettingsSchema,
    RecipeManager,
} from "@/server/games/SigilAtelier/RecipeManager";
import { RecipeRoom } from "@/server/games/SigilAtelier/RecipeRoom";
import { invalidateMiniGamesStatusCache } from "@/server/games/mini-games-status";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function makeRecipeRows(count = 12): AtelierRecipeDbRow[] {
    return Array.from({ length: count }, (_, i) => {
        const resultId = 1000 + i;
        const ingredientIds = [200 + i * 3, 201 + i * 3, 202 + i * 3];
        return {
            ankamaId: resultId,
            name: `Objet ${resultId}`,
            level: 20 + i * 5,
            typeName: "Équipement",
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            recipe: {
                job: { id: i % 2 === 0 ? 1 : 2, name: { fr: i % 2 === 0 ? "Bijoutier" : "Forgeron" } },
                resultLevel: 20 + i * 5,
                ingredients: ingredientIds.map((id) => ({ id, name: { fr: `Ingrédient ${id}` } })),
                quantities: [1, 2, 1],
            },
        };
    });
}

function makeSocket(id = "socket-secret-1", userId = "user-1", guildId = "guild-1") {
    const handlers = new Map<string, (...args: any[]) => any>();
    const socket: any = {
        id,
        data: { userId },
        handshake: { query: { guildId } },
        emit: vi.fn(),
        join: vi.fn(),
        leave: vi.fn(),
        on: vi.fn((event: string, handler: (...args: any[]) => any) => {
            handlers.set(event, handler);
            return socket;
        }),
        once: vi.fn(),
        off: vi.fn(),
    };
    return { socket, handlers };
}

function makeIo() {
    return {
        to: () => ({ emit: vi.fn() }),
        emit: vi.fn(),
    } as any;
}

beforeEach(() => {
    vi.clearAllMocks();
    resetAtelierCatalogCache();
    invalidateMiniGamesStatusCache();
    h.rateLimitMock.mockResolvedValue({ success: true, remaining: 9, reset: Date.now() + 10_000 });
    h.miniGameStatusFindUnique.mockResolvedValue(null);
    h.userProfileFindFirst.mockResolvedValue({
        pseudoDofus: "Joueur",
        discordNickname: "Joueur",
        user: { name: "Joueur", image: null },
    });
    const recipeRows = makeRecipeRows();
    h.gameItemFindMany.mockImplementation(async (args: any) => {
        const inClause = args?.where?.ankamaId?.in;
        if (Array.isArray(inClause)) {
            return inClause.map((id: number) => ({
                ankamaId: id,
                name: `Ingrédient ${id}`,
                level: 15,
                updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            }));
        }
        return recipeRows;
    });
});

describe("Atelier de Kerubim — tirage de manche sans fuite", () => {
    it("tire 5 propositions uniques (bonne réponse + 4 distracteurs) et ne met jamais la réponse dans le payload", () => {
        const recipeRows = makeRecipeRows(8);
        const ingredientRows = recipeRows.flatMap((row) => {
            const recipe = row.recipe as any;
            return recipe.ingredients.map((ingredient: any) => ({
                ankamaId: ingredient.id,
                name: ingredient.name.fr,
                level: 15,
                updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            }));
        });
        const catalog = buildAtelierCatalog(recipeRows, ingredientRows, () => true);
        expect(catalog.recipes.length).toBe(8);

        let seed = 7;
        const rng = () => {
            seed = (seed * 9301 + 49297) % 233280;
            return seed / 233280;
        };
        const recipe = catalog.recipes[0];
        const round = createAtelierRound(recipe, catalog, rng);
        expect(round).not.toBeNull();

        const optionIds = round!.options.map((option) => option.id);
        expect(round!.options).toHaveLength(5);
        expect(new Set(optionIds).size).toBe(5);
        expect(new Set(round!.options.map((option) => option.iconUrl)).size).toBe(5);
        expect(optionIds).toContain(round!.hiddenIngredient.id);
        expect(round!.options[round!.correctIndex].id).toBe(round!.hiddenIngredient.id);
        expect(new Set(round!.options.map((option) => option.name.toLowerCase())).size).toBe(5);

        const payload = buildAtelierPublicRound(round!, {
            round: 1,
            totalRounds: 10,
            endsAt: 1_800_000_000_000,
            durationMs: 15_000,
        });
        expect(payload.options).toHaveLength(5);
        expect(payload.options.every((option) => typeof option === "string")).toBe(true);
        expect(payload.ingredients.filter((ingredient) => "hidden" in ingredient)).toHaveLength(1);
        expect(payload.ingredients[round!.hiddenIndex]).toEqual({ hidden: true });
        expect(payload).not.toHaveProperty("correctIndex");
        expect(payload).not.toHaveProperty("hiddenIngredient");
        const serialized = JSON.stringify(payload);
        expect(serialized).not.toContain(round!.hiddenIngredient.name);
        expect(serialized).not.toContain("correctIndex");
        expect(serialized).not.toContain("correct");
        for (const option of payload.options) {
            expect(option).not.toContain(round!.hiddenIngredient.name);
        }
        // Aucune proposition nommée/id dans le payload : seules les icônes sortent.
        expect(serialized).not.toContain(`"id":${round!.hiddenIngredient.id}`);
    });

    it("garde les recettes valides et remplace une icône statique absente par la route locale", () => {
        const recipeRows: AtelierRecipeDbRow[] = [
            {
                ankamaId: 500,
                name: "Deux ingrédients",
                level: 10,
                typeName: "Équipement",
                updatedAt: null,
                recipe: {
                    ingredients: [{ id: 1 }, { id: 2 }],
                    quantities: [1, 1],
                },
            },
            {
                ankamaId: 501,
                name: "Trois ingrédients dont un sans icône",
                level: 10,
                typeName: "Équipement",
                updatedAt: null,
                recipe: {
                    ingredients: [{ id: 1 }, { id: 2 }, { id: 999 }],
                    quantities: [1, 1, 1],
                },
            },
            {
                ankamaId: 502,
                name: "Recette valide",
                level: 10,
                typeName: "Équipement",
                updatedAt: null,
                recipe: {
                    ingredients: [{ id: 1 }, { id: 2 }, { id: 3 }],
                    quantities: [1, 1, 1],
                    job: { name: { fr: "Bijoutier" } },
                },
            },
        ];
        const ingredientRows = [1, 2, 3, 999].map((id) => ({
            ankamaId: id,
            name: `Ingrédient ${id}`,
            level: 5,
            updatedAt: null,
        }));
        const catalog = buildAtelierCatalog(
            recipeRows,
            ingredientRows,
            (id) => id !== 999,
        );
        expect(catalog.recipes.map((recipe) => recipe.resultId)).toEqual([501, 502]);
        const recipe501 = catalog.recipes[0];
        expect(recipe501.ingredientIds).toEqual([1, 2, 999]);
        expect(recipe501.ingredients.find((ingredient) => ingredient.id === 999)?.iconUrl).toBe(
            "/api/assets-dofus/items/999",
        );
        const recipe502 = catalog.recipes[1];
        expect(recipe502.ingredientIds).toEqual([1, 2, 3]);
        expect(recipe502.jobName).toBe("Bijoutier");
    });

    it("catalogue non vide et manches jouables même sans aucune icône locale statique", () => {
        const recipeRows = makeRecipeRows(8);
        const ingredientRows = recipeRows.flatMap((row) => {
            const recipe = row.recipe as any;
            return recipe.ingredients.map((ingredient: any) => ({
                ankamaId: ingredient.id,
                name: ingredient.name.fr,
                level: 15,
                updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            }));
        });
        const catalog = buildAtelierCatalog(recipeRows, ingredientRows, () => false);
        expect(catalog.recipes).toHaveLength(8);
        for (const recipe of catalog.recipes) {
            for (const ingredient of recipe.ingredients) {
                expect(ingredient.iconUrl).toBe(`/api/assets-dofus/items/${ingredient.id}`);
            }
            expect(recipe.resultIconUrl).toBe(`/api/assets-dofus/items/${recipe.resultId}`);
        }
        const round = createAtelierRound(catalog.recipes[0], catalog, () => 0.4);
        expect(round).not.toBeNull();
        expect(round!.options).toHaveLength(5);
        expect(new Set(round!.options.map((option) => option.iconUrl)).size).toBe(5);
    });

    it("renvoie un catalogue vide proprement si la DB est vide ou en panne", async () => {
        h.gameItemFindMany.mockResolvedValueOnce([]);
        await expect(loadAtelierCatalog()).resolves.toEqual({ recipes: [], pool: [] });

        resetAtelierCatalogCache();
        h.gameItemFindMany.mockRejectedValueOnce(new Error("db down"));
        await expect(loadAtelierCatalog()).resolves.toEqual({ recipes: [], pool: [] });
    });
});

describe("Atelier de Kerubim — score serveur borné", () => {
    it("calcule 1000 * temps restant / total + bonus de bonne réponse, borné", () => {
        expect(computeAtelierScore({ correct: false, remainingMs: 15_000, totalMs: 15_000 })).toBe(0);
        expect(computeAtelierScore({ correct: true, remainingMs: 15_000, totalMs: 15_000 })).toBe(1250);
        expect(computeAtelierScore({ correct: true, remainingMs: 7_500, totalMs: 15_000 })).toBe(750);
        expect(computeAtelierScore({ correct: true, remainingMs: 99_999, totalMs: 15_000 })).toBe(1250);
        expect(computeAtelierScore({ correct: true, remainingMs: -500, totalMs: 15_000 })).toBe(250);
        expect(computeAtelierScore({ correct: true, remainingMs: 1, totalMs: 0 })).toBe(1250);
        expect(computeAtelierScore({ correct: true, remainingMs: Number.NaN, totalMs: 15_000 })).toBe(250);
    });
});

describe("Atelier de Kerubim — validation Zod des événements", () => {
    it("borne le join (roomId, manches, temps) et refuse les champs d'identité en trop", () => {
        expect(AtelierJoinSchema.safeParse({ roomId: "ATL-OK_1" }).success).toBe(true);
        expect(AtelierJoinSchema.safeParse({ roomId: "ab" }).success).toBe(false);
        expect(AtelierJoinSchema.safeParse({ roomId: "salon avec espace" }).success).toBe(false);
        expect(AtelierJoinSchema.safeParse({ roomId: "x".repeat(65) }).success).toBe(false);
        expect(AtelierJoinSchema.safeParse({ roomId: "ATL-OK_1", maxRounds: 0 }).success).toBe(false);
        expect(AtelierJoinSchema.safeParse({ roomId: "ATL-OK_1", maxRounds: 21 }).success).toBe(false);
        expect(AtelierJoinSchema.safeParse({ roomId: "ATL-OK_1", timePerRound: 4 }).success).toBe(false);
        expect(AtelierJoinSchema.safeParse({ roomId: "ATL-OK_1", timePerRound: 61 }).success).toBe(false);
        expect(AtelierJoinSchema.safeParse({ roomId: "ATL-OK_1", timePerRound: 15.5 }).success).toBe(false);
        expect(
            AtelierJoinSchema.safeParse({ roomId: "ATL-OK_1", userId: "pirate" }).success,
        ).toBe(false);
    });

    it("borne les réglages et les réponses", () => {
        expect(AtelierSettingsSchema.safeParse({ maxRounds: 10, timePerRound: 15 }).success).toBe(true);
        expect(AtelierSettingsSchema.safeParse({ maxRounds: 1 }).success).toBe(true);
        expect(AtelierSettingsSchema.safeParse({ maxRounds: 20 }).success).toBe(true);
        expect(AtelierSettingsSchema.safeParse({ maxRounds: 21 }).success).toBe(false);
        expect(AtelierSettingsSchema.safeParse({ timePerRound: 5 }).success).toBe(true);
        expect(AtelierSettingsSchema.safeParse({ timePerRound: 60 }).success).toBe(true);
        expect(AtelierSettingsSchema.safeParse({ timePerRound: 61 }).success).toBe(false);
        expect(AtelierSettingsSchema.safeParse({ score: 9999 }).success).toBe(false);

        expect(AtelierAnswerSchema.safeParse({ round: 1, optionIndex: 0 }).success).toBe(true);
        expect(AtelierAnswerSchema.safeParse({ round: 10, optionIndex: 4 }).success).toBe(true);
        expect(AtelierAnswerSchema.safeParse({ round: 0, optionIndex: 0 }).success).toBe(false);
        expect(AtelierAnswerSchema.safeParse({ round: 21, optionIndex: 0 }).success).toBe(false);
        expect(AtelierAnswerSchema.safeParse({ round: 1, optionIndex: 5 }).success).toBe(false);
        expect(AtelierAnswerSchema.safeParse({ round: 1, optionIndex: -1 }).success).toBe(false);
        expect(AtelierAnswerSchema.safeParse({ round: 1, optionIndex: 1.5 }).success).toBe(false);
        expect(
            AtelierAnswerSchema.safeParse({ round: 1, optionIndex: 1, score: 1000 }).success,
        ).toBe(false);
        expect(
            AtelierAnswerSchema.safeParse({ round: 1, optionIndex: 1, userId: "pirate" }).success,
        ).toBe(false);
    });
});

describe("Atelier de Kerubim — manager et salle", () => {
    it("refuse un joueur non membre de la guilde", async () => {
        h.userProfileFindFirst.mockResolvedValue(null);
        const manager = new RecipeManager(makeIo());
        const { socket, handlers } = makeSocket();
        manager.registerSocket(socket);
        try {
            await handlers.get("atelier:room:join")!({ roomId: "ATL-TEST" });
            expect(socket.emit).toHaveBeenCalledWith("atelier:error", {
                message: "Accès refusé : vous n'êtes pas membre de cette guilde.",
            });
            expect((manager as any).rooms.size).toBe(0);
        } finally {
            manager.destroy();
        }
    });

    it("refuse join et start en maintenance", async () => {
        h.miniGameStatusFindUnique.mockResolvedValue({
            isEnabled: false,
            maintenanceMsg: "Atelier en maintenance",
        });
        const manager = new RecipeManager(makeIo());
        const { socket, handlers } = makeSocket();
        manager.registerSocket(socket);
        try {
            await handlers.get("atelier:room:join")!({ roomId: "ATL-TEST" });
            expect(socket.emit).toHaveBeenCalledWith("atelier:error", {
                message: "Atelier en maintenance",
            });
            expect((manager as any).rooms.size).toBe(0);

            const room = new RecipeRoom(makeIo(), { id: "ATL-ROOM", guildId: "guild-1" });
            room.addPlayer(socket, { userId: "user-1", userName: "Joueur" });
            (manager as any).rooms.set("ATL-ROOM", room);
            (manager as any).socketToRoom.set(socket.id, "ATL-ROOM");
            socket.emit.mockClear();
            await handlers.get("atelier:game:start")!();
            expect(socket.emit).toHaveBeenCalledWith("atelier:error", {
                message: "Atelier en maintenance",
            });
            expect(room.getState()).toBe("LOBBY");
            room.destroy();
        } finally {
            manager.destroy();
        }
    });

    it("plafonne le salon à 8 joueurs", async () => {
        const manager = new RecipeManager(makeIo());
        const sockets = Array.from({ length: 8 }, (_, i) => {
            const { socket, handlers } = makeSocket(`socket-${i}`, `user-${i}`, "guild-1");
            manager.registerSocket(socket);
            return { socket, handlers };
        });
        try {
            for (const entry of sockets) {
                await entry.handlers.get("atelier:room:join")!({ roomId: "ATL-FULL" });
            }
            const room = (manager as any).rooms.get("ATL-FULL") as RecipeRoom;
            expect(room.getPlayers()).toHaveLength(8);

            const extra = makeSocket("socket-9", "user-9", "guild-1");
            manager.registerSocket(extra.socket);
            await extra.handlers.get("atelier:room:join")!({ roomId: "ATL-FULL" });
            expect(extra.socket.emit).toHaveBeenCalledWith("atelier:error", {
                message: "Le salon est complet (8 joueurs max).",
            });
            expect(room.getPlayers()).toHaveLength(8);
        } finally {
            manager.destroy();
        }
    });

    it("refuse une double réponse, masque les scores pendant la manche et révèle à la fin", async () => {
        const emit = vi.fn();
        const io = { to: () => ({ emit }) } as any;
        const room = new RecipeRoom(io, {
            id: "ATL-TEST",
            guildId: "guild-1",
            maxRounds: 10,
            timePerRound: 15,
        });
        const socketA = makeSocket("socket-a", "user-a", "guild-1").socket;
        const socketB = makeSocket("socket-b", "user-b", "guild-1").socket;
        room.addPlayer(socketA, { userId: "user-a", userName: "Alice" });
        room.addPlayer(socketB, { userId: "user-b", userName: "Bob" });
        room.toggleReady("socket-b");
        await room.startGame("socket-a");

        expect(room.getState()).toBe("PLAYING");
        const secret = (room as any).currentSecret;
        expect(secret).toBeTruthy();
        const correctIndex: number = secret.correctIndex;
        const wrongIndex = (correctIndex + 1) % 5;

        room.handleAnswer("socket-a", correctIndex, 1);
        const alice = (room as any).players.find((player: any) => player.id === "socket-a");
        const scoreAfterFirst = alice.score;
        expect(scoreAfterFirst).toBeGreaterThanOrEqual(250);
        expect(scoreAfterFirst).toBeLessThanOrEqual(1250);

        // Double réponse : ignorée, le score ne bouge pas.
        room.handleAnswer("socket-a", wrongIndex, 1);
        expect(alice.score).toBe(scoreAfterFirst);
        expect(alice.lastAnswer.optionIndex).toBe(correctIndex);

        const playingSync = emit.mock.calls
            .filter((call: any[]) => call[0] === "atelier:sync")
            .at(-1)![1];
        expect(playingSync.state).toBe("PLAYING");
        expect(playingSync.round).toBeTruthy();
        expect(playingSync.reveal).toBeNull();
        const playingSerialized = JSON.stringify(playingSync);
        expect(playingSerialized).not.toContain(secret.hiddenIngredient.name);
        expect(playingSerialized).not.toContain("correctIndex");
        for (const player of playingSync.players) {
            expect(player).not.toHaveProperty("score");
        }

        // Le deuxième joueur répond : la manche se termine et révèle la bonne réponse.
        room.handleAnswer("socket-b", wrongIndex, 1);
        expect(room.getState()).toBe("ROUND_END");
        const revealSync = emit.mock.calls
            .filter((call: any[]) => call[0] === "atelier:sync")
            .at(-1)![1];
        expect(revealSync.state).toBe("ROUND_END");
        expect(revealSync.reveal.correctIndex).toBe(correctIndex);
        expect(revealSync.reveal.correctName).toBe(secret.hiddenIngredient.name);
        expect(revealSync.reveal.results).toHaveLength(2);
        const bobResult = revealSync.reveal.results.find((result: any) => result.userId === "user-b");
        expect(bobResult.correct).toBe(false);
        expect(bobResult.points).toBe(0);
        const aliceResult = revealSync.reveal.results.find(
            (result: any) => result.userId === "user-a",
        );
        expect(aliceResult.correct).toBe(true);
        expect(aliceResult.points).toBe(scoreAfterFirst);
        expect(revealSync.players.every((player: any) => typeof player.score === "number")).toBe(
            true,
        );

        // Un timeout de révélation est programmé (nettoyé par destroy).
        expect((room as any).phaseTimeout).toBeTruthy();
        expect(ATELIER_REVEAL_MS).toBeGreaterThan(0);
        room.destroy();
    });

    it("reste en lobby avec un message propre si le catalogue est vide", async () => {
        resetAtelierCatalogCache();
        h.gameItemFindMany.mockResolvedValueOnce([]);
        const emit = vi.fn();
        const io = { to: () => ({ emit }) } as any;
        const room = new RecipeRoom(io, { id: "ATL-EMPTY", guildId: "guild-1" });
        const socket = makeSocket("socket-empty", "user-empty", "guild-1").socket;
        room.addPlayer(socket, { userId: "user-empty", userName: "Solo" });
        await room.startGame("socket-empty");
        expect(room.getState()).toBe("LOBBY");
        expect(emit).toHaveBeenCalledWith("atelier:error", {
            message: expect.stringMatching(/Catalogue de recettes indisponible/),
        });
        room.destroy();
    });

    it("rate limit par userId (join/list/answer), jamais par socket.id", async () => {
        h.rateLimitMock.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() });
        const manager = new RecipeManager(makeIo());
        const { socket, handlers } = makeSocket("socket-secret-xyz", "user-42", "guild-1");
        manager.registerSocket(socket);
        try {
            await handlers.get("atelier:room:join")!({ roomId: "ATL-TEST" });
            expect(h.rateLimitMock).toHaveBeenCalledWith("atelier:room:join:user-42", 10, 10_000);
            expect(String(h.rateLimitMock.mock.calls[0][0])).not.toContain("socket-secret-xyz");
            expect(socket.emit).toHaveBeenCalledWith("atelier:error", {
                message: expect.stringMatching(/Trop de requêtes/),
            });

            socket.emit.mockClear();
            await handlers.get("atelier:room:list")!();
            expect(h.rateLimitMock).toHaveBeenCalledWith("atelier:room:list:user-42", 30, 10_000);

            socket.emit.mockClear();
            await handlers.get("atelier:answer")!({ round: 1, optionIndex: 0 });
            expect(h.rateLimitMock).toHaveBeenCalledWith("atelier:answer:user-42", 20, 5_000);
        } finally {
            manager.destroy();
        }
    });

    it("résout l'identité côté serveur avec resolveGameIdentity", async () => {
        await expect(
            resolveGameIdentity(
                { data: { userId: "u-server" }, handshake: { query: { guildId: "guild-1" } } } as any,
                "guild-1",
            ),
        ).resolves.toMatchObject({ userId: "u-server", guildId: "guild-1" });
        const managerSource = codeOnly(read("src/server/games/SigilAtelier/RecipeManager.ts"));
        expect(managerSource).toContain("resolveGameIdentity");
        expect(managerSource).toContain("socket.data?.userId");
        expect(managerSource).not.toContain("userData");
        expect(managerSource).not.toMatch(/(?<!socket\.)\bdata\??\.(userId|userName)\b/);
        expect(managerSource).not.toMatch(/const\s*\{[^}]*\buserId\b[^}]*\}\s*=\s*data/);
        expect(managerSource).not.toContain("playerObj");
    });
});

describe("Atelier de Kerubim — page, gardes de source et découverte", () => {
    it("la page applique auth + canViewMiniGames + module minigames + AccessDenied", () => {
        const page = codeOnly(
            read("src/app/dashboard/[guildId]/mini-jeux/atelier-kerubim/page.tsx"),
        );
        expect(page).toContain("auth()");
        expect(page).toContain('redirect("/")');
        expect(page).toContain("canViewMiniGames");
        expect(page).toContain('isModuleEnabled(guildId, "minigames")');
        expect(page).toContain("isSuperAdmin");
        expect(page).toContain("AccessDenied");
        expect(page).toContain("AtelierKerubimGame");
        // Mise en page standard du dashboard partagée par les 3 pages de mini-jeux.
        expect(page).toContain("MiniGamesImmersive");
        expect(page).toContain("MiniGamePageShell");
        const shell = codeOnly(read("src/components/games/shell/MiniGamePageShell.tsx"));
        expect(shell).toContain("100dvh");
        expect(shell).not.toContain("fixed top-[64px]");
        expect(page).not.toContain("fixed top-[64px]");
        expect(page).not.toContain("rounded-b-3xl");
    });

    it("le client ne contient ni identité client, ni couleur en dur, ni classes proscrites", () => {
        const client = codeOnly(read("src/components/atelier/AtelierKerubimGame.tsx"));
        expect(client).toContain("withCredentials: true");
        expect(client).toContain("query: { guildId }");
        expect(client).toContain("atelier:room:join");
        expect(client).toContain("atelier:answer");
        expect(client).toContain("useReducedMotion");
        expect(client).toContain("data-reduced");
        expect(client).toContain("onError");
        expect(client).not.toContain("userData");
        expect(client).not.toContain("playerObj");
        expect(client).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        for (const forbidden of [
            "backdrop-blur",
            "rounded-2xl",
            "rounded-3xl",
            "shadow-2xl",
            "font-black",
            "bg-zinc-",
            "text-zinc-",
            "bg-slate-",
            "text-slate-",
            "bg-black",
            "text-white",
            "text-black",
            "bg-emerald-",
            "text-emerald-",
            "bg-amber-",
            "text-amber-",
            "bg-red-",
            "text-red-",
            "bg-rose-",
            "text-rose-",
        ]) {
            expect(client, forbidden).not.toContain(forbidden);
        }
        expect(client).toContain('emit("atelier:room:join", { roomId');
    });

    it("le manager est enregistré dans le serveur WebSocket et le catalogue reste local", () => {
        const server = codeOnly(read("src/server/websocket/server.ts"));
        expect(server).toContain("RecipeManager");
        expect(server).toContain("atelierManager.registerSocket(socket)");
        expect(server).toContain("atelierManager.handleDisconnect(socket)");

        const catalog = codeOnly(read("src/server/games/SigilAtelier/atelier-catalog.ts"));
        expect(catalog).toContain("resolveLocalItemIconUrl");
        expect(catalog).not.toContain("http://");
        expect(catalog).not.toContain("https://");
        expect(catalog).toContain("resetAtelierCatalogCache");
    });

    it("le hub mini-jeux expose L'Atelier de Kerubim sur la 3e carte de l'Arène", () => {
        const arena = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        const registry = codeOnly(read("src/lib/games/arena-registry.ts"));
        const card = codeOnly(read("src/components/games/arena/ArenaGameCard.tsx"));
        expect(arena).toContain("ARENA_GAMES");
        expect(arena).toContain("ArenaGameCard");
        expect(registry).toContain("/mini-jeux/atelier-kerubim");
        expect(registry).toContain("Atelier de Kerubim");
        expect(registry.indexOf("L'Atelier de Kerubim")).toBeGreaterThan(
            registry.indexOf("Sigil-Bomb"),
        );
        expect(card).toContain("da-minijeux-arena-card");
        expect(card).toContain("Hammer");

        const hub = codeOnly(read("src/app/dashboard/[guildId]/mini-jeux/page.tsx"));
        expect(hub).toContain("ModuleTourReplayButton");
        expect(hub).not.toContain("mini-jeux/atelier-kerubim");
    });

    it("le CSS de l'atelier est délimité et n'ajoute aucun hex ni rayon > 12 px", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("L'ATELIER DE KERUBIM");
        expect(start).toBeGreaterThan(-1);
        const block = css.slice(start);
        expect(block).toContain(".da-atelier-root");
        expect(block).toContain("prefers-reduced-motion");
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((match) =>
            match[1].trim(),
        );
        for (const radius of radii) {
            const px = radius.match(/(\d+(?:\.\d+)?)px/g) ?? [];
            for (const value of px) {
                expect(parseFloat(value)).toBeLessThanOrEqual(12);
            }
        }
    });
});
