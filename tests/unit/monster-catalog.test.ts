/**
 * Catalogue bestiaire client (Passe E) : lecture des `MonsterStat` synchronisés pour les
 * listes/familles/filtres, drapeau `documented` (SEO), repli statique si base illisible.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const {
    monsterStatFindMany,
    monsterStatFindUnique,
    dungeonFindMany,
    bountyFindMany,
    titanFindMany,
} = vi.hoisted(() => ({
    monsterStatFindMany: vi.fn(),
    monsterStatFindUnique: vi.fn(),
    dungeonFindMany: vi.fn(),
    bountyFindMany: vi.fn(),
    titanFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    db: {
        monsterStat: {
            findMany: (...args: unknown[]) => monsterStatFindMany(...args),
            findUnique: (...args: unknown[]) => monsterStatFindUnique(...args),
        },
        dungeon: { findMany: (...args: unknown[]) => dungeonFindMany(...args) },
        bounty: { findMany: (...args: unknown[]) => bountyFindMany(...args) },
        titan: { findMany: (...args: unknown[]) => titanFindMany(...args) },
    },
}));
vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

type CatalogMod = typeof import("@/lib/monster-catalog");
type ScopeMod = typeof import("@/server/game/normal-monster-scope");
type CoreMod = typeof import("@/lib/monster-stats-core");
let catalog: CatalogMod;
let scope: ScopeMod;
let core: CoreMod;

const NOW = new Date("2026-12-26T00:00:00.000Z");

function storedRow(overrides: Record<string, unknown> = {}) {
    return {
        monsterId: 147,
        monsterName: "Bouftou Royal",
        lastSyncedAt: NOW,
        stats: {
            id: 147,
            name: "Bouftou Royal",
            source: "client",
            documented: true,
            familyId: 9,
            grades: [{ level: 30, lifePoints: 610 }],
            encyclo: {
                raceId: 9,
                superRaceId: 2,
                subareaIds: [82],
                names: {
                    raceName: "Bouftous",
                    superRaceName: "Créatures d'Astrub",
                    zoneName: "Cour du Bouftou Royal",
                },
            },
        },
        ...overrides,
    };
}

beforeAll(async () => {
    vi.stubEnv("VITEST", "false");
    vi.resetModules();
    catalog = await import("@/lib/monster-catalog");
    scope = await import("@/server/game/normal-monster-scope");
    core = await import("@/lib/monster-stats-core");
});

afterAll(() => {
    vi.unstubAllEnvs();
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITEST", "false");
    catalog.resetClientMonsterCatalogCache();
    monsterStatFindMany.mockResolvedValue([
        storedRow(),
        storedRow({
            monsterId: 500,
            monsterName: "Monstre de quête",
            lastSyncedAt: new Date("2026-12-25T12:00:00.000Z"),
            stats: {
                id: 500,
                name: "Monstre de quête",
                source: "client",
                documented: false,
                familyId: 196,
                grades: [{ level: 40 }, { level: 42 }],
                encyclo: {
                    raceId: 196,
                    superRaceId: 3,
                    subareaIds: [471],
                    names: {
                        raceName: "Monstres de quête de Pwâk",
                        superRaceName: "Créatures de quête",
                    },
                },
            },
        }),
        storedRow({
            monsterId: 489,
            monsterName: "Piou Rouge",
            stats: {
                id: 489,
                name: "Piou Rouge",
                source: "client",
                documented: true,
                familyId: 33,
                grades: [{ level: 2 }],
                encyclo: {
                    raceId: 33,
                    superRaceId: 1,
                    subareaIds: [1],
                    names: { raceName: "Pious", superRaceName: "Créatures diverses" },
                },
            },
        }),
    ]);
    dungeonFindMany.mockResolvedValue([{ name: "Cour du Bouftou Royal", bossName: "Bouftou Royal" }]);
    bountyFindMany.mockResolvedValue([]);
    titanFindMany.mockResolvedValue([]);
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("loadClientMonsterCatalog — base synchronisée", () => {
    it("mappe identité, famille, niveau, sous-zones et drapeau documented", async () => {
        const rows = await catalog.loadClientMonsterCatalog();
        expect(rows.map((row) => row.monsterId)).toEqual([147, 500, 489]);
        expect(rows[0]).toMatchObject({
            monsterId: 147,
            name: "Bouftou Royal",
            raceId: 9,
            raceName: "Bouftous",
            superRaceId: 2,
            superRaceName: "Créatures d'Astrub",
            level: 30,
            documented: true,
            subareaIds: [82],
            slug: "bouftou-royal",
        });
        expect(rows[1]).toMatchObject({
            monsterId: 500,
            raceId: 196,
            raceName: "Monstres de quête de Pwâk",
            superRaceId: 3,
            superRaceName: "Créatures de quête",
            level: 40,
            documented: false,
            subareaIds: [471],
            slug: "monstre-de-quete",
        });
    });

    it("une fiche legacy sans champ documented reste documentée ; une fiche explicite false non", async () => {
        monsterStatFindMany.mockResolvedValue([
            storedRow({ stats: { id: 147, name: "Bouftou Royal", source: "client", familyId: 9, encyclo: {} } }),
            storedRow({
                monsterId: 501,
                monsterName: "Catalogue",
                stats: { id: 501, name: "Catalogue", source: "client", documented: false, encyclo: {} },
            }),
        ]);
        const rows = await catalog.loadClientMonsterCatalog();
        expect(rows.find((row) => row.monsterId === 147)?.documented).toBe(true);
        expect(rows.find((row) => row.monsterId === 501)?.documented).toBe(false);
    });

    it("sert les sous-zones et la résolution par slug depuis la base", async () => {
        const bySubarea = await catalog.listClientMonstersBySubarea(471);
        expect(bySubarea.map((row) => row.monsterId)).toEqual([500]);
        const bySlug = await catalog.findClientMonsterCatalogBySlug("monstre-de-quete");
        expect(bySlug?.monsterId).toBe(500);
        expect(await catalog.findClientMonsterCatalogBySlug("inconnu-xyz")).toBeNull();
    });

    it("le sitemap ne garde que les fiches documentées, hors boss/avis/titans", async () => {
        const slugs = await scope.listSiphonedNormalMonsterSlugs();
        expect(slugs.map((row) => row.slug)).toEqual(["piou-rouge"]);
        expect(slugs[0].lastSyncedAt).toBe(NOW);
    });

    it("résout une fiche par slug depuis le catalogue, avec son drapeau documented", async () => {
        monsterStatFindUnique.mockResolvedValue({
            monsterName: "Monstre de quête",
            lastSyncedAt: NOW,
            stats: {
                id: 500,
                name: "Monstre de quête",
                source: "client",
                documented: false,
                familyId: 196,
                grades: [{ level: 40, lifePoints: 500 }],
                encyclo: { raceId: 196, superRaceId: 3, subareaIds: [471] },
            },
        });
        const fiche = await core.getLocalMonsterFiche("monstre-de-quete");
        expect(fiche).toMatchObject({
            monsterId: 500,
            name: "Monstre de quête",
            source: "siphon",
            documented: false,
        });
    });

    it("repli statique si la base est illisible, sans indexer automatiquement", async () => {
        monsterStatFindMany.mockRejectedValue(new Error("db down"));
        catalog.resetClientMonsterCatalogCache();
        const rows = await catalog.loadClientMonsterCatalog();
        expect(rows.length).toBeGreaterThan(5000);
        expect(rows.some((row) => row.monsterId === 489 && row.name === "Piou Rouge")).toBe(true);
        expect(rows.every((row) => row.documented === false)).toBe(true);
    });

    it("les listes/familles/zones de game-data-actions lisent le catalogue synchronisé", () => {
        const actions = readFileSync("src/server/actions/game-data-actions.ts", "utf8");
        expect(actions).toContain("loadClientMonsterCatalog()");
        expect(actions).toContain("listClientMonstersBySubarea");
        expect(actions).toContain("buildSubareaFamiliesFromCatalog");
        expect(actions).not.toContain("listUnityMonsters()");
        expect(actions).not.toContain("localMonsterRaces");
    });
});
