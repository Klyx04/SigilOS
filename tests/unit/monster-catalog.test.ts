/**
 * Catalogue bestiaire client (Passe E) : fusion socle statique + `MonsterStat` client,
 * listes/familles/filtres, drapeau `documented` (SEO), sous-zones, repli fail-soft et
 * invalidation/cache.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { subareaMonsterIds } from "@/lib/subarea-monsters";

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
            drops: [{ objectId: 10917, name: "Cuir de Bouftou", percent: 53 }],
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

describe("loadClientMonsterCatalog — fusion base client + socle statique", () => {
    it("mappe identité, famille, niveau, sous-zones et drapeau documented depuis la base", async () => {
        const rows = await catalog.loadClientMonsterCatalog();
        // La base partielle (3 lignes) ne tronque jamais le socle statique complet.
        expect(rows.length).toBeGreaterThanOrEqual(5205);
        expect(rows.find((row) => row.monsterId === 147)).toMatchObject({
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
            origin: "database",
        });
        expect(rows.find((row) => row.monsterId === 500)).toMatchObject({
            monsterId: 500,
            raceId: 196,
            raceName: "Monstres de quête de Pwâk",
            superRaceId: 3,
            superRaceName: "Créatures de quête",
            level: 40,
            documented: false,
            subareaIds: [471],
            slug: "monstre-de-quete",
            origin: "database",
        });
        const untouched = rows.find((row) => row.origin === "static" && row.monsterId > 0);
        expect(untouched).toBeDefined();
        expect(untouched?.documented).toBe(false);
    });

    it("une fiche client legacy sans champ documented reste documentée ; une fiche explicite false non", async () => {
        monsterStatFindMany.mockResolvedValue([
            storedRow({ stats: { id: 147, name: "Bouftou Royal", source: "client", familyId: 9, encyclo: {} } }),
            storedRow({
                monsterId: 501,
                monsterName: "Catalogue",
                stats: { id: 501, name: "Catalogue", source: "client", documented: false, encyclo: {} },
            }),
        ]);
        catalog.resetClientMonsterCatalogCache();
        const rows = await catalog.loadClientMonsterCatalog();
        expect(rows.find((row) => row.monsterId === 147)?.documented).toBe(true);
        expect(rows.find((row) => row.monsterId === 501)?.documented).toBe(false);
    });

    it("ignore lignes legacy non-client, noms parasites et garde le socle statique ; accepte un nouveau monstre client", async () => {
        monsterStatFindMany.mockResolvedValue([
            storedRow({
                monsterId: 99999,
                monsterName: "[object Object]",
                stats: { id: 99999, name: "[object Object]", source: "client", documented: true, encyclo: {} },
            }),
            storedRow({
                monsterId: 88888,
                monsterName: "Legacy",
                stats: { id: 88888, name: "Legacy", source: "dofusdb", documented: true, encyclo: {} },
            }),
            storedRow({
                monsterId: 147,
                monsterName: "Bouftou Royal",
                stats: { id: 147, name: "Bouftou Royal", source: "dofusdb", documented: true, encyclo: {} },
            }),
            storedRow({
                monsterId: 77777,
                monsterName: "Nouveau Monstre",
                stats: {
                    id: 77777,
                    name: "Nouveau Monstre",
                    source: "client",
                    documented: false,
                    encyclo: {},
                },
            }),
        ]);
        catalog.resetClientMonsterCatalogCache();
        const rows = await catalog.loadClientMonsterCatalog();
        expect(rows.some((row) => row.slug === "object-object")).toBe(false);
        expect(rows.some((row) => row.monsterId === 99999 || row.monsterId === 88888)).toBe(false);
        const bouftou = rows.find((row) => row.monsterId === 147);
        expect(bouftou?.origin).toBe("static");
        expect(bouftou?.documented).toBe(false);
        const nouveau = rows.find((row) => row.monsterId === 77777);
        expect(nouveau).toMatchObject({ name: "Nouveau Monstre", origin: "database", documented: false });

        const slugs = await scope.listSiphonedNormalMonsterSlugs();
        expect(slugs.map((row) => row.slug)).not.toContain("object-object");
        expect(slugs).toEqual([]);
    });

    it("préfère la fiche documentée, puis la plus complète, pour résoudre un homonyme", async () => {
        monsterStatFindMany.mockResolvedValue([
            storedRow({
                monsterId: 7835,
                monsterName: "Bouftou Royal",
                stats: {
                    id: 7835,
                    name: "Bouftou Royal",
                    source: "client",
                    documented: false,
                    drops: [{ objectId: 10917, percent: 53 }],
                    encyclo: { raceId: 298 },
                },
            }),
            storedRow({
                monsterId: 147,
                monsterName: "Bouftou Royal",
                stats: { id: 147, name: "Bouftou Royal", source: "client", documented: false, drops: [], encyclo: {} },
            }),
        ]);
        catalog.resetClientMonsterCatalogCache();
        const sansDoc = await catalog.findClientMonsterCatalogBySlug("bouftou-royal");
        expect(sansDoc?.monsterId).toBe(7835);

        monsterStatFindMany.mockResolvedValue([
            storedRow({
                monsterId: 7835,
                monsterName: "Bouftou Royal",
                stats: {
                    id: 7835,
                    name: "Bouftou Royal",
                    source: "client",
                    documented: false,
                    drops: [{ objectId: 10917, percent: 53 }],
                    encyclo: {},
                },
            }),
            storedRow({
                monsterId: 147,
                monsterName: "Bouftou Royal",
                stats: { id: 147, name: "Bouftou Royal", source: "client", documented: true, drops: [], encyclo: {} },
            }),
        ]);
        catalog.resetClientMonsterCatalogCache();
        const avecDoc = await catalog.findClientMonsterCatalogBySlug("bouftou-royal");
        expect(avecDoc?.monsterId).toBe(147);
    });

    it("sitemap : seules les fiches documentées en base, hors boss/avis/titans", async () => {
        const slugs = await scope.listSiphonedNormalMonsterSlugs();
        expect(slugs.map((row) => row.slug)).toEqual(["piou-rouge"]);
        expect(slugs[0].lastSyncedAt).toBe(NOW);
    });

    it("sous-zone : base client prioritaire + complément statique sans doublon", async () => {
        const staticIds = subareaMonsterIds(471);
        expect(staticIds.length).toBeGreaterThan(0);
        const rows = await catalog.listClientMonstersBySubarea(471);
        expect(rows.some((row) => row.monsterId === 500 && row.origin === "database")).toBe(true);
        for (const staticId of staticIds) {
            expect(rows.some((row) => row.monsterId === staticId)).toBe(true);
        }
        expect(new Set(rows.map((row) => row.monsterId)).size).toBe(rows.length);
    });

    it("sous-zone : une fiche client fait foi et n'est pas ré-ajoutée par l'ancien mapping statique", async () => {
        const staticId = subareaMonsterIds(471)[0];
        monsterStatFindMany.mockResolvedValue([
            storedRow({
                monsterId: staticId,
                monsterName: "Monstre déplacé",
                stats: {
                    id: staticId,
                    name: "Monstre déplacé",
                    source: "client",
                    documented: false,
                    encyclo: { subareaIds: [999] },
                },
            }),
        ]);
        catalog.resetClientMonsterCatalogCache();
        const rows = await catalog.listClientMonstersBySubarea(471);
        expect(rows.some((row) => row.monsterId === staticId)).toBe(false);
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

    it("une fiche legacy non-client n'est jamais indexable même lue par id", async () => {
        monsterStatFindUnique.mockResolvedValue({
            monsterName: "Legacy",
            lastSyncedAt: NOW,
            stats: { id: 600, name: "Legacy", source: "dofusdb" },
        });
        const fiche = await core.getLocalMonsterFiche(600);
        expect(fiche?.source).toBe("siphon");
        expect(fiche?.documented).toBe(false);
    });

    it("repli statique dégradé si la base est illisible, jamais mis en cache 5 min", async () => {
        monsterStatFindMany.mockRejectedValue(new Error("db down"));
        catalog.resetClientMonsterCatalogCache();
        const degraded = await catalog.loadClientMonsterCatalogState();
        expect(degraded.degraded).toBe(true);
        expect(degraded.rows.length).toBeGreaterThan(5000);
        expect(degraded.rows.some((row) => row.monsterId === 489 && row.name === "Piou Rouge")).toBe(true);
        expect(degraded.rows.every((row) => row.documented === false)).toBe(true);

        // La base revient : sans reset, on relit immédiatement les vraies fiches documentées.
        monsterStatFindMany.mockResolvedValue([
            storedRow({
                monsterId: 147,
                monsterName: "Bouftou Royal",
                stats: {
                    id: 147,
                    name: "Bouftou Royal",
                    source: "client",
                    documented: true,
                    encyclo: { raceId: 9 },
                },
            }),
        ]);
        const recovered = await catalog.loadClientMonsterCatalogState();
        expect(recovered.degraded).toBe(false);
        expect(recovered.rows.find((row) => row.monsterId === 147)?.documented).toBe(true);
    });

    it("single-flight : le sommaire et le périmètre sitemap ne lancent qu'une lecture MonsterStat", async () => {
        let resolveRows: (rows: unknown[]) => void = () => undefined;
        monsterStatFindMany.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolveRows = resolve;
                }),
        );
        catalog.resetClientMonsterCatalogCache();
        const first = catalog.loadClientMonsterCatalog();
        const second = scope.listSiphonedNormalMonsterSlugs();
        await Promise.resolve();
        resolveRows([
            storedRow(),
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
                    encyclo: { raceId: 33, superRaceId: 1, names: { raceName: "Pious" } },
                },
            }),
        ]);
        const [rows, slugs] = await Promise.all([first, second]);
        expect(rows.length).toBeGreaterThanOrEqual(5205);
        expect(slugs.map((row) => row.slug)).toEqual(["piou-rouge"]);
        expect(monsterStatFindMany).toHaveBeenCalledTimes(1);
    });

    it("les listes/familles/zones de game-data-actions lisent le catalogue synchronisé", () => {
        const actions = readFileSync("src/server/actions/game-data-actions.ts", "utf8");
        const catalogSource = readFileSync("src/lib/monster-catalog.ts", "utf8");
        expect(actions).toContain("loadClientMonsterCatalog()");
        expect(actions).toContain("loadClientMonsterCatalogState()");
        expect(actions).toContain("listClientMonstersBySubarea");
        expect(actions).toContain("buildSubareaFamiliesFromCatalog");
        expect(actions).not.toContain("listUnityMonsters()");
        expect(actions).not.toContain("localMonsterRaces");
        expect(catalogSource).toContain('export const BESTIARY_HUB_CACHE_KEY = "bestiary:hub:v4";');
    });
});
