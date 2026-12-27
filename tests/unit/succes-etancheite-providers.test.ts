/**
 * Mini-lot « étanchéité Succès / Encyclopédie / Défis » — les 3 providers restent en
 * secours dormant : en mode client (bêta), aucune lecture live DofusDB/Dofensive n'est
 * joignable depuis ces surfaces. Tout ce qui manque en local échoue proprement (placeholder,
 * fiche vide, erreur « source client ») — jamais de repli réseau silencieux.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const mockMonsterStatFindUnique = vi.fn();
vi.mock("@/lib/prisma", () => ({
    db: {
        monsterStat: {
            findUnique: (...args: any[]) => mockMonsterStatFindUnique(...args),
        },
    },
}));

const mockLoadClientMonsterCatalog = vi.fn();
vi.mock("@/lib/monster-catalog", () => ({
    loadClientMonsterCatalog: (...args: any[]) => mockLoadClientMonsterCatalog(...args),
}));

const mockGetClientMapDataFromSnapshot = vi.fn();
const mockGetClientDungeonInfoFromSnapshot = vi.fn();
const mockGetClientDungeonBossMonstersFromSnapshot = vi.fn();
vi.mock("@/server/game/client-dungeon-catalog", () => ({
    getClientMapDataFromSnapshot: (...args: any[]) => mockGetClientMapDataFromSnapshot(...args),
    getClientDungeonInfoFromSnapshot: (...args: any[]) => mockGetClientDungeonInfoFromSnapshot(...args),
    getClientDungeonBossMonstersFromSnapshot: (...args: any[]) => mockGetClientDungeonBossMonstersFromSnapshot(...args),
}));

const mockDofusDbFetch = vi.fn();
vi.mock("@/lib/dofusdb-limiter", () => ({
    dofusDbFetch: (...args: any[]) => mockDofusDbFetch(...args),
}));

const mockRecordCronExecution = vi.fn();
vi.mock("@/lib/cron-telemetry", () => ({
    recordCronExecution: (...args: any[]) => mockRecordCronExecution(...args),
    recordCronRefusal: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { isLegacyWriterDormant, resolveGameDataSourceOwner } from "@/lib/game-data-source-mode";
import {
    buildClientDungeonIndex,
    getClientDungeonBossMonsters,
    getClientDungeonInfoForBoss,
    getClientDungeonMapData,
} from "@/lib/dungeons/client-dungeon-snapshot";
import { getMonsterSpellLevels, resolveMonsterNames } from "@/server/actions/monster-spell-actions";
import { getDofensiveDungeonForBoss, getDofensiveMap } from "@/lib/dofensive-api";
import { GET as getSyncRaidSpells } from "@/app/api/cron/sync-raid-spells/route";

const BETA_ENV = { NEXT_PUBLIC_APP_URL: "https://beta.sigilos.fr" } as Record<string, string | undefined>;
const PROD_ENV = { NEXT_PUBLIC_APP_URL: "https://sigilos.fr" } as Record<string, string | undefined>;

function forbiddenFetch() {
    return vi.fn(() => {
        throw new Error("appel réseau interdit (source client)");
    });
}

beforeEach(() => {
    vi.clearAllMocks();
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("mode source — familles cartes et images", () => {
    it("donne les cartes et les images au client sur la bêta, au secours ailleurs", () => {
        expect(resolveGameDataSourceOwner("maps", BETA_ENV)).toBe("client");
        expect(resolveGameDataSourceOwner("maps", PROD_ENV)).toBe("secours");
        expect(isLegacyWriterDormant("maps", BETA_ENV)).toBe(true);
        expect(isLegacyWriterDormant("images", BETA_ENV)).toBe(true);
        expect(isLegacyWriterDormant("images", PROD_ENV)).toBe(false);
    });

    it("accepte une bascule explicite secours et refuse une valeur inconnue", () => {
        expect(resolveGameDataSourceOwner("maps", { ...BETA_ENV, GAME_DATA_SOURCE_MAPS: "secours" })).toBe("secours");
        expect(resolveGameDataSourceOwner("images", { ...BETA_ENV, GAME_DATA_SOURCE_IMAGES: "secours" })).toBe("secours");
        expect(() => resolveGameDataSourceOwner("maps", { ...BETA_ENV, GAME_DATA_SOURCE_MAPS: "dofensive" })).toThrow(
            /Valeur invalide pour GAME_DATA_SOURCE_MAPS/,
        );
    });
});

describe("catalogue de cartes client (snapshot dungeon_maps + dungeons)", () => {
    const rooms = [
        {
            id: 1001,
            name: "Grotte Test - Première salle",
            dungeon_ids: [900],
            blocked: [5],
            holes: [6],
            red: [7],
            blue: [8],
            cells_count: 560,
            pos_x: -1,
            pos_y: 2,
            sub_area_id: 10,
        },
        {
            // Variante vide de la même salle : ne doit jamais remplacer le layout jouable.
            id: 1002,
            name: "Grotte Test - Première salle",
            dungeon_ids: [900],
            blocked: [],
            holes: [9],
            red: [],
            blue: [],
            cells_count: 560,
        },
        {
            id: 1011,
            name: "Grotte Test - Deuxième salle",
            dungeon_ids: [900],
            blocked: [15],
            holes: [16],
            red: [17, 18],
            blue: [19],
            cells_count: 560,
        },
        {
            id: 2001,
            name: "Antre Test - Antichambre",
            dungeon_ids: [901],
            blocked: [2],
            holes: [],
            red: [3],
            blue: [4],
            cells_count: 560,
        },
        {
            id: 2002,
            name: "Antre Test - Salle du trône",
            dungeon_ids: [901],
            blocked: [22],
            holes: [],
            red: [23],
            blue: [24],
            cells_count: 560,
        },
    ];
    const dungeons = [
        { id: 900, name: "Grotte Test", bosses: [500], boss_names: ["Boss Test"], map_ids: [1001, 1011] },
        { id: 901, name: "Antre Test", bosses: [501], boss_names: ["Gardien Test"], map_ids: [2001, 2002] },
    ];

    it("construit grille + placements depuis le snapshot client (bleu = alliés, rouge = ennemis)", () => {
        const index = buildClientDungeonIndex(rooms, dungeons);
        const map = getClientDungeonMapData(index, 1001);
        expect(map).not.toBeNull();
        expect(map?.id).toBe(1001);
        expect(map?.dungeon).toEqual({ id: 900, name: "Grotte Test" });
        expect(map?.cells[0][5]).toBe(2);
        expect(map?.cells[0][6]).toBe(1);
        expect(map?.allyCells).toEqual([8]);
        expect(map?.enemyCells).toEqual([7]);
        expect(map?.isBossMap).toBe(false);
        expect(getClientDungeonMapData(index, 1011)?.isBossMap).toBe(true);
    });

    it("résout un donjon par son nom ou son boss et marque la salle du boss", () => {
        const index = buildClientDungeonIndex(rooms, dungeons);
        const byName = getClientDungeonInfoForBoss(index, "Boss Test", "Grotte Test");
        expect(byName?.dungeonId).toBe(900);
        expect(byName?.maps.map((m) => m.id)).toEqual([1001, 1011]);
        expect(byName?.maps.map((m) => m.isBoss)).toEqual([false, true]);
        expect(byName?.maps.every((m) => m.fromClient === true)).toBe(true);
        expect(byName?.bossMonsterId).toBe(500);

        const byBoss = getClientDungeonInfoForBoss(index, "Gardien Test");
        expect(byBoss?.dungeonId).toBe(901);
        expect(byBoss?.maps).toHaveLength(2);
        expect(byBoss?.maps.filter((m) => m.isBoss)).toHaveLength(1);
    });

    it("expose les coordonnées et la sous-zone quand le snapshot les porte", () => {
        const index = buildClientDungeonIndex(rooms, dungeons, [{ id: 10, name: "Sous-zone Test" }]);
        const map = getClientDungeonMapData(index, 1001);
        expect(map?.coordinates).toEqual({ x: -1, y: 2 });
        expect(map?.subarea).toEqual({ id: 10, name: "Sous-zone Test" });
        const fallback = buildClientDungeonIndex(rooms, dungeons);
        expect(getClientDungeonMapData(fallback, 1001)?.subarea).toBeNull();
    });

    it("retombe sur le boss quand le nom de donjon fourni ne matche aucun libellé du snapshot", () => {
        const index = buildClientDungeonIndex(rooms, dungeons);
        const info = getClientDungeonInfoForBoss(index, "Boss Test", "Ancien nom de donjon");
        expect(info?.dungeonId).toBe(900);
        expect(info?.bossMonsterId).toBe(500);
    });

    it("désambiguïse un boss partagé par le nom du donjon (variantes/jumeaux)", () => {
        const sharedRooms = [
            { id: 3001, name: "Jumeau A - Salle unique", dungeon_ids: [910], blocked: [], holes: [], red: [1], blue: [2], cells_count: 560 },
            { id: 3002, name: "Jumeau B - Salle unique", dungeon_ids: [911], blocked: [], holes: [], red: [3], blue: [4], cells_count: 560 },
        ];
        const sharedDungeons = [
            { id: 911, name: "Jumeau B", bosses: [77, 78], boss_names: ["Boss Partagé", "Second Boss"], map_ids: [3002] },
            { id: 910, name: "Jumeau A (Aventure)", bosses: [77], boss_names: ["Boss Partagé"], map_ids: [3001] },
        ];
        const index = buildClientDungeonIndex(sharedRooms, sharedDungeons);
        const monsters = getClientDungeonBossMonsters(index, "Boss Partagé", "Jumeau B", 77);
        expect(monsters.map((m) => m.id)).toEqual([77, 78]);
        expect(monsters[0]?.name).toBe("Boss Partagé");
    });

    it("choisit le boss demandé comme bossMonsterId dans un donjon multi-boss", () => {
        const sharedDungeons = [
            { id: 912, name: "Multi Boss", bosses: [87, 88], boss_names: ["Premier", "Second"], map_ids: [3101] },
        ];
        const sharedRooms = [
            { id: 3101, name: "Multi Boss - Salle", dungeon_ids: [912], blocked: [], holes: [], red: [1], blue: [2], cells_count: 560 },
        ];
        const index = buildClientDungeonIndex(sharedRooms, sharedDungeons);
        expect(getClientDungeonInfoForBoss(index, "Second", "Multi Boss")?.bossMonsterId).toBe(88);
        expect(getClientDungeonInfoForBoss(index, "Premier", "Multi Boss")?.bossMonsterId).toBe(87);
    });

    it("expose les boss du donjon pour le repli local des monstres de salle", () => {
        const index = buildClientDungeonIndex(rooms, dungeons);
        expect(getClientDungeonBossMonsters(index, "Boss Test", "Grotte Test")).toEqual([
            { id: 500, name: "Boss Test", imageUrl: "/api/assets-dofus/monsters/500", isBoss: true },
        ]);
        expect(getClientDungeonBossMonsters(index, "Inconnu", "Donjon inconnu")).toEqual([]);
    });
});

describe("fiches monstres — sorts et invocations lus en base (mode client)", () => {
    it("getMonsterSpellLevels lit MonsterStat et ne touche jamais DofusDB", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockMonsterStatFindUnique.mockResolvedValue({
            monsterId: 8333,
            monsterName: "Mureine",
            stats: {
                source: "client",
                spells: [
                    {
                        id: 252,
                        name: "Sort Test",
                        apCost: 2,
                        minRange: 1,
                        range: 6,
                        maxCastPerTurn: 2,
                        maxCastPerTarget: 1,
                        castTestLos: false,
                        castInLine: true,
                        castInDiagonal: false,
                    },
                ],
                drops: [{ objectId: 10, name: "Objet", percent: 5 }],
                encyclo: { aggressiveZoneSize: 3 },
                passive: { spellId: 99, name: "Passif de combat" },
            },
        });

        const res = await getMonsterSpellLevels(8333);

        expect(res.success).toBe(true);
        expect(res.data?.monsterName).toBe("Mureine");
        expect(res.data?.spells[0]).toMatchObject({ spellId: 252, name: "Sort Test", apCost: 2, range: 6 });
        expect(res.data?.spells[0]?.conditions).toEqual(
            expect.arrayContaining(["Ne nécessite pas de ligne de vue", "Lançable en ligne uniquement"]),
        );
        expect(res.data?.startingSpell).toEqual({ id: 99, name: "Passif de combat", levelId: null });
        expect(mockDofusDbFetch).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("getMonsterSpellLevels échoue explicitement sans ligne locale (jamais de repli réseau)", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockMonsterStatFindUnique.mockResolvedValue(null);

        const res = await getMonsterSpellLevels(424242);

        expect(res.success).toBe(false);
        expect(res.error).toContain("source client");
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockDofusDbFetch).not.toHaveBeenCalled();
    });

    it("getMonsterSpellLevels refuse une ligne legacy (source ≠ client) sans repli réseau", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockMonsterStatFindUnique.mockResolvedValue({
            monsterId: 4242,
            monsterName: "Legacy",
            stats: { spells: [{ id: 1, name: "Ancien" }] },
        });

        const res = await getMonsterSpellLevels(4242);

        expect(res.success).toBe(false);
        expect(res.error).toContain("source client");
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockDofusDbFetch).not.toHaveBeenCalled();
    });

    it("resolveMonsterNames résout les invocations via le catalogue local", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockLoadClientMonsterCatalog.mockResolvedValue([
            { monsterId: 500, name: "Murare" },
            { monsterId: 501, name: "Autre" },
        ]);

        const res = await resolveMonsterNames([500, 999]);

        expect(res.success).toBe(true);
        expect(res.data).toEqual({ 500: "Murare" });
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockDofusDbFetch).not.toHaveBeenCalled();
    });
});

describe("cartes et salles — aucun appel Dofensive en mode client", () => {
    it("getDofensiveDungeonForBoss sert le snapshot client et coupe le réseau", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockGetClientDungeonInfoFromSnapshot.mockResolvedValue({
            dungeonId: 900,
            dungeonName: "Grotte Test",
            maps: [{ id: 1001, name: "Grotte Test - Première salle", isBoss: false, fromClient: true }],
            monsters: [{ id: 500, name: "Boss Test" }],
            bossMonsterId: 500,
        });

        const res = await getDofensiveDungeonForBoss("Boss Test", "Grotte Test");

        expect(res.success).toBe(true);
        expect(res.data?.dungeonId).toBe(900);
        expect(res.data?.maps[0]?.fromClient).toBe(true);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("getDofensiveDungeonForBoss échoue sans snapshot (aucun repli DofusDB/Dofensive)", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockGetClientDungeonInfoFromSnapshot.mockResolvedValue(null);

        const res = await getDofensiveDungeonForBoss("Boss Inconnu", "Donjon Inconnu");

        expect(res.success).toBe(false);
        expect(res.error).toContain("source client");
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("getDofensiveMap sert la carte client du snapshot puis coupe le réseau", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockGetClientMapDataFromSnapshot.mockResolvedValue({
            id: 555555,
            name: "Grotte Test - Première salle",
            subarea: null,
            dungeon: { id: 900, name: "Grotte Test" },
            isBossMap: false,
            coordinates: null,
            cells: [[0]],
            allyCells: [8],
            enemyCells: [7],
        });

        const res = await getDofensiveMap(555555);

        expect(res.success).toBe(true);
        expect(res.data?.allyCells).toEqual([8]);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("getDofensiveMap échoue proprement sur une carte absente du local (mode client)", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockGetClientMapDataFromSnapshot.mockResolvedValue(null);

        const res = await getDofensiveMap(666666);

        expect(res.success).toBe(false);
        expect(res.error).toContain("source client");
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("getDofensiveMap sans placement client : dernier recours local avant l'échec, zéro réseau", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockGetClientMapDataFromSnapshot.mockResolvedValue({
            id: 777777,
            name: "Salle sans départ",
            subarea: null,
            dungeon: { id: 900, name: "Grotte Test" },
            isBossMap: true,
            coordinates: null,
            cells: [[0]],
            allyCells: [],
            enemyCells: [],
        });

        const res = await getDofensiveMap(777777);

        expect(res.success).toBe(true);
        expect(res.data?.id).toBe(777777);
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe("monstres de salle — repli réseau coupé en mode client", () => {
    it("getDungeonMonsters est gardé par le mode source avant tout appel DofusDB", () => {
        const src = readFileSync("src/server/actions/game-data-actions.ts", "utf8");
        const start = src.indexOf("export async function getDungeonMonsters");
        const end = src.indexOf("export async function updateGodBountyRecord");
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const fn = src.slice(start, end);
        const guard = fn.indexOf('isLegacyWriterDormant("monsters")');
        const network = fn.indexOf("dofusDbFetch(");
        expect(guard).toBeGreaterThan(-1);
        expect(network).toBeGreaterThan(-1);
        expect(guard).toBeLessThan(network);
        expect(src).toContain('import { isLegacyWriterDormant } from "@/lib/game-data-source-mode"');
    });
});

describe("cron sync-raid-spells — en veille quand le client possède le bestiaire", () => {
    it("répond skipped sans résoudre de noms ni appeler DofusDB", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        vi.stubEnv("CRON_SECRET", "test-cron-secret");
        const fetchSpy = forbiddenFetch();
        vi.stubGlobal("fetch", fetchSpy);
        mockRecordCronExecution.mockResolvedValue(true);

        const res = await getSyncRaidSpells(
            new Request("http://localhost/api/cron/sync-raid-spells", {
                headers: { "x-cron-secret": "test-cron-secret" },
            }),
        );
        const body = await res.json();

        expect(res.status).toBe(200);
        expect(body).toMatchObject({ success: true, idle: true, reason: "source-client", skipped: [] });
        expect(mockDofusDbFetch).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockRecordCronExecution).toHaveBeenCalledWith(
            "sync_raid_spells",
            expect.objectContaining({ summary: expect.stringContaining("En veille") }),
        );
    });
});
