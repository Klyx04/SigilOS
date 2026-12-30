import { describe, it, expect, vi, beforeEach } from "vitest";
import { getClassSpells } from "@/server/actions/dofus-spells-actions";
import { COMMON_SPELLS } from "@/lib/common-spells";
import * as dofusdbFetchModule from "@/lib/dofusdb-fetch";

// Mock du module de transport : on contrôle la "donnée DofusDB" sans réseau.
vi.mock("@/lib/dofusdb-fetch", () => ({
    dofusdbFetch: vi.fn(),
}));

// Mock Prisma : la persistance `ClassSpellbook` ne doit JAMAIS toucher la vraie
// base en test (le write-through écrirait sinon dans la BDD de dev).
const { mockClassSpellbook } = vi.hoisted(() => ({
    mockClassSpellbook: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn((args: unknown) => Promise.resolve(args)),
    },
}));
vi.mock("@/lib/prisma", () => ({
    db: { classSpellbook: mockClassSpellbook },
}));

const mockedDofusdbFetch = dofusdbFetchModule.dofusdbFetch as unknown as ReturnType<typeof vi.fn>;

// Un sort de classe (Cra) : name/description en objets L10n, img, spellLevels.
const CRA_SPELL = {
    id: 10591,
    name: { fr: "Flèche Magique", en: "Magic Arrow" },
    description: { fr: "Inflige des dommages Feu." },
    img: "https://api.dofusdb.fr/img/spells/sort_10591.png",
    spellLevels: [100001],
};

// Le breed Cra (DofusDB) liant la classe à ses sorts via `breedSpellsId`.
const CRA_BREED = {
    id: 9,
    shortName: { fr: "Crâ" },
    breedSpellsId: [10591],
};

// Le niveau résolu du grade max : dégâts 8-12 Feu (effectId 92 = dégât Feu).
// Champs réels DofusDB (`range`, `criticalHitProbability`, `grade`, `previewZones`,
// `castInLine`/`castInDiagonal`/`castTestLos`, `zoneDescr` sur les effets).
const CRA_LEVEL = {
    id: 100001,
    grade: 6,
    apCost: 3,
    minRange: 8,
    range: 24,
    criticalHitProbability: 5,
    castInLine: false,
    castInDiagonal: false,
    castTestLos: true,
    previewZones: [{ size: 1, range: 24 }],
    effects: [
        { effectId: 92, effectElement: 2, diceNum: 8, diceSide: 12, zoneDescr: { shape: 80, param1: 1, param2: 0 } },
    ],
};

describe("getClassSpells — onglet Sorts (dofusbook)", () => {
    beforeEach(() => {
        vi.unstubAllEnvs();
        mockedDofusdbFetch.mockReset();
        mockClassSpellbook.findUnique.mockReset();
        mockClassSpellbook.findUnique.mockResolvedValue(null);
        mockClassSpellbook.upsert.mockClear();
    });

    it("refuse une classe hors bornes sans appel réseau", async () => {
        const res = await getClassSpells(0);
        expect(res.success).toBe(false);
        expect(mockedDofusdbFetch).not.toHaveBeenCalled();
    });

    it("résout les sorts via /breeds (breedSpellsId) puis /spells + /spell-levels", async () => {
        mockedDofusdbFetch.mockImplementation((path: string) => {
            if (path.startsWith("/breeds?")) {
                return Promise.resolve([CRA_BREED]);
            }
            if (path.startsWith("/spells?")) {
                return Promise.resolve([CRA_SPELL]);
            }
            if (path.startsWith("/spell-levels?")) {
                return Promise.resolve([CRA_LEVEL]);
            }
            return Promise.resolve([]);
        });

        const res = await getClassSpells(9);
        expect(res.success).toBe(true);
        expect(res.data?.classId).toBe(9);
        expect(res.data?.className).toBe("Cra"); // rempli via getClassName

        const spell = res.data?.spells[0];
        expect(spell?.id).toBe(10591);
        expect(spell?.name).toBe("Flèche Magique"); // L10n résolu
        expect(spell?.imageUrl).toBe("https://api.dofusdb.fr/img/spells/sort_10591.png"); // img → imageUrl
        expect(spell?.apCost).toBe(3);
        expect(spell?.maxRange).toBe(24); // `range` DofusDB → maxRange
        expect(spell?.criticalChance).toBe(5); // `criticalHitProbability`
        expect(spell?.grade).toBe(6); // `grade` DofusDB (alias level)

        // Dégât direct extrait (effectId 92, diceNum 8, diceSide 12, élement Feu).
        expect(spell?.damages).toHaveLength(1);
        expect(spell?.damages[0]).toMatchObject({ min: 8, max: 12, element: "feu", grade: 6 });
        expect(spell?.damages[0].zone).toEqual({ shape: "P", size: 1 });

        // Contraintes de lancer du grade suivies (LdV / ligne / diagonale).
        expect(spell?.castTestLos).toBe(true);
        expect(spell?.castInLine).toBe(false);
        expect(spell?.castInDiagonal).toBe(false);
        expect(spell?.grades?.[0].castTestLos).toBe(true);

        // Les variantes (grades) accessibles sont exposées pour le sélecteur « 1 2 3 ».
        expect(spell?.grades).toHaveLength(1);
        expect(spell?.grades?.[0].grade).toBe(6);
        expect(spell?.grades?.[0].damages[0]).toMatchObject({ min: 8, max: 12, element: "feu", grade: 6 });

        // Sans ligne ClassSpellbook #0, les sorts communs viennent du repli statique (24 sorts).
        expect(res.data?.commonSpells).toHaveLength(COMMON_SPELLS.length);
        expect(res.data?.commonSpells.length).toBe(24);
    });

    it("sert les sorts communs depuis ClassSpellbook #0 (snapshot client) quand la ligne existe", async () => {
        const storedCommon = COMMON_SPELLS.slice(0, 2);
        mockClassSpellbook.findUnique.mockImplementation((args: { where: { classId: number } }) =>
            Promise.resolve(
                args.where.classId === 0
                    ? { classId: 0, className: "Communs", spells: storedCommon, spellCount: storedCommon.length }
                    : null,
            ),
        );
        mockedDofusdbFetch.mockImplementation((path: string) => {
            if (path.startsWith("/breeds?")) return Promise.resolve([CRA_BREED]);
            if (path.startsWith("/spells?")) return Promise.resolve([CRA_SPELL]);
            if (path.startsWith("/spell-levels?")) return Promise.resolve([CRA_LEVEL]);
            return Promise.resolve([]);
        });

        const res = await getClassSpells(9);
        expect(res.success).toBe(true);
        expect(res.data?.commonSpells.map((s) => s.name)).toEqual(storedCommon.map((s) => s.name));
        expect(res.data?.commonSpells[0].id).toBe(storedCommon[0].id);
    });

    it("spells=client : sert le grimoire stocké sans appel DofusDB (même périmé), et échoue explicitement s'il manque", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_SPELLS", "client");
        const storedSpells = COMMON_SPELLS.slice(0, 1);
        mockClassSpellbook.findUnique.mockImplementation((args: { where: { classId: number } }) =>
            Promise.resolve(
                args.where.classId === 9
                    ? { classId: 9, className: "Cra", spells: storedSpells, spellCount: 1, updatedAt: new Date(0) }
                    : null,
            ),
        );

        const served = await getClassSpells(9);
        expect(served.success).toBe(true);
        expect(served.data?.spells.map((s) => s.id)).toEqual(storedSpells.map((s) => s.id));
        expect(served.data?.fromCache).toBe(true);
        expect(mockedDofusdbFetch).not.toHaveBeenCalled();

        mockClassSpellbook.findUnique.mockResolvedValue(null);
        const missing = await getClassSpells(9);
        expect(missing.success).toBe(false);
        expect(missing.error).toMatch(/source client/i);
        expect(mockedDofusdbFetch).not.toHaveBeenCalled();
        vi.unstubAllEnvs();
    });

    it("retombe sur le repli statique si la ligne ClassSpellbook #0 est corrompue", async () => {
        mockClassSpellbook.findUnique.mockImplementation((args: { where: { classId: number } }) =>
            Promise.resolve(
                args.where.classId === 0
                    ? { classId: 0, className: "Communs", spells: [{ id: 1, name: "Cassé" }], spellCount: 1 }
                    : null,
            ),
        );
        mockedDofusdbFetch.mockImplementation((path: string) => {
            if (path.startsWith("/breeds?")) return Promise.resolve([CRA_BREED]);
            if (path.startsWith("/spells?")) return Promise.resolve([CRA_SPELL]);
            if (path.startsWith("/spell-levels?")) return Promise.resolve([CRA_LEVEL]);
            return Promise.resolve([]);
        });

        const res = await getClassSpells(9);
        expect(res.success).toBe(true);
        expect(res.data?.commonSpells).toHaveLength(24);
    });

    it("retourne une liste vide (pas d'erreur) si aucune donnée DofusDB", async () => {
        mockedDofusdbFetch.mockResolvedValue([]);
        const res = await getClassSpells(9);
        expect(res.success).toBe(true);
        expect(res.data?.spells).toHaveLength(0);
    });
});
