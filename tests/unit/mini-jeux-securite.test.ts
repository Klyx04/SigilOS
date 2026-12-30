import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { findFirst, authMock, getUserContextMock } = vi.hoisted(() => ({
    findFirst: vi.fn(),
    authMock: vi.fn(),
    getUserContextMock: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
    db: {
        userProfile: { findFirst, findMany: vi.fn() },
        geoguesserRank: { findMany: vi.fn() },
        geoguesserScore: { groupBy: vi.fn() },
        bombRank: { findMany: vi.fn() },
        bombScore: { groupBy: vi.fn() },
    },
}));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: getUserContextMock }));

import { openRoundMapId, sealRoundMapId } from "@/lib/geoguesser-round-token";
import { resolveGameIdentity } from "@/server/games/game-identity";
import { GeoguesserRoom } from "@/server/games/SigilGuesser/GeoguesserRoom";
import { WorldMapService } from "@/server/games/SigilGuesser/WorldMapService";
import { getGeoguesserLadder } from "@/server/actions/geoguesser-actions";
import { getBombLadder } from "@/server/actions/bomb-actions";

process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-mini-jeux-securite-0123456789";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("jeton opaque de tuile Sigil-Guesser", () => {
    it("chiffre puis relit le mapId sans l'exposer en clair", () => {
        const token = sealRoundMapId(241970192, 60_000, 1_000);
        expect(token).not.toContain("241970192");
        expect(openRoundMapId(token, 1_000)).toBe(241970192);
    });

    it("refuse un jeton falsifié, mal formé ou expiré", () => {
        const token = sealRoundMapId(12345, 1_000, 1_000);
        expect(openRoundMapId(token + "x", 1_000)).toBeNull();
        expect(openRoundMapId("v1.a.b.c", 1_000)).toBeNull();
        expect(openRoundMapId(token, 2_001)).toBeNull();
    });

    it("refuse un mapId invalide au scellement", () => {
        expect(() => sealRoundMapId(0)).toThrow();
        expect(() => sealRoundMapId(1.5)).toThrow();
    });
});

describe("identité de jeu résolue côté serveur", () => {
    beforeEach(() => {
        findFirst.mockReset();
    });

    it("utilise socket.data.userId et le profil ACTIVE de la guilde, jamais un pseudo client", async () => {
        findFirst.mockResolvedValue({
            pseudoDofus: "PseudoServeur",
            discordNickname: "Nick",
            user: { name: "Compte", image: "https://cdn.example/avatar.png" },
        });
        const socket = { data: { userId: "user-server-1" } } as any;
        const identity = await resolveGameIdentity(socket, "guild-1");
        expect(identity).toEqual({
            userId: "user-server-1",
            guildId: "guild-1",
            userName: "PseudoServeur",
            userAvatar: "https://cdn.example/avatar.png",
        });
        expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ status: "ACTIVE", userId: "user-server-1" }),
        }));
    });

    it("refuse sans identité de session ou si le profil n'est pas membre de la guilde", async () => {
        await expect(resolveGameIdentity({ data: {} } as any, "guild-1")).resolves.toBeNull();
        findFirst.mockResolvedValue(null);
        await expect(resolveGameIdentity({ data: { userId: "u" } } as any, "guild-1")).resolves.toBeNull();
        await expect(resolveGameIdentity({ data: { userId: "u" } } as any, "")).resolves.toBeNull();
    });
});

describe("GeoguesserRoom — aucune fuite de la carte cible pendant le tour", () => {
    it("envoie seulement un jeton opaque en IN_PROGRESS et révèle le mapId en RESULT", () => {
        const emit = vi.fn();
        const io = { to: () => ({ emit }) } as any;
        const room = new GeoguesserRoom(io, { id: "room-1", guildId: "guild-1", maxRounds: 5, timePerRound: 30 });
        (room as any).players = [{
            id: "socket-secret-1", userId: "user-1", userName: "Joueur", score: 0,
            hasGuessed: false, isConnected: true, isSpectator: false, lastGuess: null,
        }];
        (room as any).targetMapIds = [241970192];
        (room as any).currentRound = 1;
        (room as any).currentMapToken = "jeton-opaque";
        (room as any).state = "IN_PROGRESS";

        emit.mockClear();
        room.syncState();
        const inProgress = emit.mock.calls.at(-1)![1];
        expect(inProgress.currentMapToken).toBe("jeton-opaque");
        expect(inProgress.currentMapId).toBeUndefined();
        expect(inProgress.targetMapIds).toBeUndefined();
        expect(JSON.stringify(inProgress)).not.toContain("241970192");
        expect(inProgress.participants[0].id).toBeUndefined();
        expect(JSON.stringify(inProgress)).not.toContain("socket-secret-1");

        (room as any).state = "RESULT";
        emit.mockClear();
        room.syncState();
        const result = emit.mock.calls.at(-1)![1];
        expect(result.currentMapId).toBe(241970192);
        expect(result.currentMapToken).toBeUndefined();
    });

    it("génère un jeton scellé au démarrage d'un round", () => {
        const code = codeOnly(read("src/server/games/SigilGuesser/GeoguesserRoom.ts"));
        expect(code).toContain("sealRoundMapId");
        expect(code).toContain("currentMapToken");
        expect(code).toContain("Math.max(60_000");
        expect(code).toContain("currentWorldId");
    });

    it("en SPECIAL, expose le monde de la cible sans jamais fuiter mapId ni coordonnées pendant la manche", () => {
        WorldMapService.getInstance().loadData();
        const emit = vi.fn();
        const io = { to: () => ({ emit }) } as any;
        const room = new GeoguesserRoom(io, {
            id: "room-special",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
            gameMode: "SPECIAL",
        });
        (room as any).players = [{
            id: "socket-special-1", userId: "user-1", userName: "Joueur", score: 0,
            hasGuessed: false, isConnected: true, isSpectator: false, lastGuess: null,
        }];
        (room as any).targetMapIds = [241970192];
        (room as any).currentRound = 1;
        (room as any).currentMapToken = "jeton-opaque";
        (room as any).state = "IN_PROGRESS";

        emit.mockClear();
        room.syncState();
        const inProgress = emit.mock.calls.at(-1)![1];
        expect(inProgress.gameMode).toBe("SPECIAL");
        expect(inProgress.currentWorldId).toBe(1);
        expect(inProgress.currentMapId).toBeUndefined();
        expect(inProgress.currentMapToken).toBe("jeton-opaque");
        expect(inProgress.targetMapIds).toBeUndefined();
        expect(JSON.stringify(inProgress)).not.toContain("241970192");
        expect(inProgress.participants?.[0]?.x).toBeUndefined();

        (room as any).gameMode = "NORMAL";
        emit.mockClear();
        room.syncState();
        const normal = emit.mock.calls.at(-1)![1];
        expect(normal.currentWorldId).toBeUndefined();
        expect(normal.currentMapId).toBeUndefined();

        (room as any).gameMode = "SPECIAL";
        (room as any).state = "RESULT";
        emit.mockClear();
        room.syncState();
        const result = emit.mock.calls.at(-1)![1];
        expect(result.currentWorldId).toBe(1);
        expect(result.currentMapId).toBe(241970192);
        expect(result.currentMapToken).toBeUndefined();
        void room.destroy();
    });
});

describe("garde-fous statiques mini-jeux", () => {
    it("les actions multi-joueurs legacy dangereuses ont disparu", () => {
        const code = codeOnly(read("src/server/actions/geoguesser-multi-actions.ts"));
        for (const forbidden of [
            "startGeoguesserSession",
            "submitSessionGuess",
            "getSessionStatus",
            "advanceSessionRound",
            "finishGeoguesserSession",
            "deleteGeoguesserSession",
            "updateGeoguesserLadder",
            "sigilguesser:ladder:v1",
        ]) {
            expect(code, forbidden).not.toContain(forbidden);
        }
        expect(code).not.toContain("targetMapIds");
        expect(code).toContain("getUserContext");
    });

    it("les scores arbitraires envoyés par le client ne sont plus des server actions", () => {
        expect(codeOnly(read("src/server/actions/geoguesser-actions.ts"))).not.toContain("submitGeoguesserScore");
        expect(codeOnly(read("src/server/actions/bomb-actions.ts"))).not.toContain("submitBombScore");
        const client = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        expect(client).not.toContain("submitGeoguesserScore");
        for (const legacy of [
            "startGeoguesserSession",
            "submitSessionGuess",
            "getSessionStatus",
            "advanceSessionRound",
        ]) {
            expect(client, legacy).not.toContain(legacy);
        }
    });

    it("les managers identifient les joueurs via socket.data.userId et resolveGameIdentity", () => {
        const geo = codeOnly(read("src/server/games/SigilGuesser/GeoguesserManager.ts"));
        expect(geo).toContain("resolveGameIdentity");
        expect(geo).not.toMatch(/const\s*\{[^}]*\buserId\b[^}]*\}\s*=\s*data/);
        expect(geo).not.toContain("userName: pseudo");
        expect(geo).not.toContain("userAvatar: avatarUrl");
        const bomb = codeOnly(read("src/server/games/SigilBomb/BombManager.ts"));
        expect(bomb).toContain("resolveGameIdentity");
        expect(bomb).not.toMatch(/playerObj\?\.userId|playerObj\.userId/);
        expect(bomb).not.toContain("io.emit(\"bomb:room:list\"");
        expect(bomb).not.toContain("resetToLobby()");
    });

    it("la page Sigil-Bomb applique les mêmes gardes que le hub mini-jeux", () => {
        const page = codeOnly(read("src/app/dashboard/[guildId]/mini-jeux/sigil-bomb/page.tsx"));
        expect(page).toContain("canViewMiniGames");
        expect(page).toContain('isModuleEnabled(guildId, "minigames")');
    });

    it("la tuile de jeu passe par la route opaque, pas par /game-data/hd_maps/{id}", () => {
        const client = read("src/components/worldmap/interactive-map-v2.tsx");
        expect(client).toContain("/api/games/geoguesser/round/");
        expect(client).toContain("currentMapToken");
    });
});

describe("ladders protégés par authentification et appartenance", () => {
    beforeEach(() => {
        authMock.mockReset();
        getUserContextMock.mockReset();
    });

    it("getGeoguesserLadder refuse un visiteur non authentifié", async () => {
        authMock.mockResolvedValue(null);
        await expect(getGeoguesserLadder("guild-1")).resolves.toEqual([]);
    });

    it("getBombLadder refuse un membre sans accès mini-jeux", async () => {
        authMock.mockResolvedValue({ user: { id: "u1" } });
        getUserContextMock.mockResolvedValue({ isAuthenticated: true, isMember: true, canViewMiniGames: false });
        await expect(getBombLadder("guild-1")).resolves.toEqual([]);
    });
});
