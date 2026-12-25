/**
 * Passe E — en mode client, `getMonsterStats` ne touche jamais DofusDB :
 * la fiche locale `MonsterStat` fait foi (y compris en anglais, sans enrichissement EN),
 * sinon repli bestiaire local `unity-bestiary.json` sans écriture, sinon échec explicite.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mockFindMany = vi.fn();
const mockFindUnique = vi.fn();

vi.mock("@/lib/prisma", () => ({
    db: {
        monsterStat: {
            findMany: (...args: unknown[]) => mockFindMany(...args),
            findUnique: (...args: unknown[]) => mockFindUnique(...args),
        },
    },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

type MonsterStatsCore = typeof import("@/lib/monster-stats-core");
let getMonsterStats: MonsterStatsCore["getMonsterStats"];
let getLocalMonsterFiche: MonsterStatsCore["getLocalMonsterFiche"];

const NOW = new Date();
const LOCAL_PAYLOAD = {
    id: 147,
    name: "Bouftou Royal",
    source: "client",
    grades: [
        {
            level: 30,
            lifePoints: 610,
            actionPoints: 7,
            movementPoints: 5,
            resists: { neutral: 35, earth: 20, fire: 20, water: 25, air: 5 },
            carac: { wisdom: 120, strength: 120, intelligence: 120, chance: 120, agility: 120 },
            tackle: 22,
            evade: 22,
        },
    ],
    drops: [{ objectId: 10917, name: "Petite caisse de cadeaux", imageUrl: "/api/assets-dofus/items/10917", percent: 100 }],
    spells: [{ id: 252, name: "Guérison Bouftou", apCost: 2, effects: ["51 à 75 soins Feu"] }],
};

beforeAll(async () => {
    vi.stubEnv("VITEST", "false");
    vi.resetModules();
    ({ getMonsterStats, getLocalMonsterFiche } = await import("@/lib/monster-stats-core"));
});

afterAll(() => {
    vi.unstubAllEnvs();
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITEST", "false");
    vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
    mockFindMany.mockResolvedValue([]);
    mockFindUnique.mockResolvedValue(null);
    vi.unstubAllGlobals();
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("getMonsterStats — mode client", () => {
    it("sert le bestiaire local sans aucun appel réseau quand aucune fiche n'est en base", async () => {
        const fetchSpy = vi.fn(() => Promise.reject(new Error("réseau interdit")));
        vi.stubGlobal("fetch", fetchSpy);

        const res = await getMonsterStats("Piou Rouge");
        expect(res.success).toBe(true);
        expect(res.data?.source).toBe("unity");
        expect(res.data?.name).toBe("Piou Rouge");
        expect(res.data?.grades?.length).toBe(5);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("échoue explicitement pour un monstre inconnu, sans repli réseau", async () => {
        const fetchSpy = vi.fn(() => Promise.reject(new Error("réseau interdit")));
        vi.stubGlobal("fetch", fetchSpy);

        const res = await getMonsterStats("Monstre Inexistant XYZ 999");
        expect(res.success).toBe(false);
        expect(res.error).toContain("source client");
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("sert une fiche locale en anglais sans requête DofusDB d'enrichissement des butins", async () => {
        const fetchSpy = vi.fn(() => Promise.reject(new Error("réseau interdit")));
        vi.stubGlobal("fetch", fetchSpy);
        mockFindMany.mockResolvedValue([{ stats: LOCAL_PAYLOAD, lastSyncedAt: NOW }]);

        const res = await getMonsterStats("Bouftou Royal", undefined, false, undefined, "en");
        expect(res.success).toBe(true);
        expect(res.data?.source).toBe("client");
        expect(res.data?.drops?.[0]?.nameEn ?? null).toBeNull();
        expect(res.data?.grades?.[0]?.tackle).toBe(22);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("forceRefresh en mode client reste local (aucun appel DofusDB)", async () => {
        const fetchSpy = vi.fn(() => Promise.reject(new Error("réseau interdit")));
        vi.stubGlobal("fetch", fetchSpy);
        mockFindUnique.mockResolvedValue({ stats: LOCAL_PAYLOAD, lastSyncedAt: NOW });

        const res = await getMonsterStats("Bouftou Royal", undefined, true, 147);
        expect(res.success).toBe(true);
        expect(res.data?.source).toBe("client");
        expect(res.data?.spells?.[0]?.id).toBe(252);
        expect(fetchSpy).not.toHaveBeenCalled();

        const fiche = await getLocalMonsterFiche(147);
        expect(fiche?.source).toBe("siphon");
        expect(fiche?.name).toBe("Bouftou Royal");
    });
});
