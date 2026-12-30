/**
 * Sorts — l'icône vit dans l'ESPACE D'ICÔNE (`sort_<iconId>`), jamais sous l'id du sort.
 *
 * Mesure bêta (GAME_DATA_SOURCE_IMAGES=client, pack F7) : seuls
 * `public/uploads/assets-dofus/spells/sort_<iconId>.webp` sont alimentés ;
 * `/api/assets-dofus/spells/<idSort>` rend le placeholder transparent.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSiphon = vi.fn();
vi.mock("@/lib/dofus-asset-siphon", () => ({
    ASSET_DIRS: {},
    PUBLIC_ASSET_PATHS: {},
    getAssetStorageStats: vi.fn(),
    getLocalAssetUrl: vi.fn(),
    getValidatedAssetUrl: vi.fn(),
    siphonAndCompressImage: (...args: any[]) => mockSiphon(...args),
    siphonItemIconsBatchCore: vi.fn(),
}));

const mockDofusdbFetch = vi.fn();
vi.mock("@/lib/dofusdb-fetch", () => ({
    dofusdbFetch: (...args: any[]) => mockDofusdbFetch(...args),
}));

vi.mock("@/lib/prisma", () => ({
    db: {
        classSpellbook: {
            findUnique: vi.fn().mockResolvedValue(null),
            upsert: vi.fn((args: unknown) => Promise.resolve(args)),
        },
    },
}));

vi.mock("@/lib/game-data-changelog", () => ({
    diffCollection: vi.fn(() => []),
    recordGameDataChanges: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/server/actions/super-admin-actions", () => ({
    isSuperAdmin: vi.fn().mockResolvedValue(true),
    canAccessBrick: vi.fn().mockResolvedValue(true),
}));

// Coupent la chaîne d'imports (next-auth via actions non utilisées ici).
vi.mock("@/server/actions/dofensive-actions", () => ({
    getDofensiveDungeonForBoss: vi.fn(),
}));
vi.mock("@/server/actions/game-data-actions", () => ({
    getMonsterStats: vi.fn(),
}));
vi.mock("@/lib/dofensive-sync", () => ({
    persistMonsterStat: vi.fn(),
}));

import { extractSpellIconId, normalizeSpell } from "@/lib/dofus-spell-normalize";
import { siphonClassSpellbooksCore } from "@/lib/class-spells-siphon";
import { warmClassSpellbook } from "@/server/actions/asset-siphon-actions";

const LEVEL = {
    id: 900001,
    grade: 1,
    apCost: 3,
    minRange: 1,
    range: 5,
    criticalHitProbability: 5,
    effects: [],
};

const SPELL_WITH_ICON = {
    id: 6267,
    name: { fr: "Jardinage" },
    description: { fr: "Sort de jardinage." },
    iconId: 15561,
    img: "https://api.dofusdb.fr/img/spells/sort_15561.png",
    spellLevels: [LEVEL.id],
};

const SPELL_WITHOUT_ICON = {
    id: 777,
    name: { fr: "Sans icône" },
    description: { fr: "Sort sans icône exploitable." },
    iconId: -1,
    img: "https://api.dofusdb.fr/img/spells/sort_0.png",
    spellLevels: [LEVEL.id],
};

const CRA_BREED = {
    id: 9,
    shortName: { fr: "Crâ" },
    breedSpellsId: [SPELL_WITH_ICON.id, SPELL_WITHOUT_ICON.id],
};

function mockDofusDb() {
    mockDofusdbFetch.mockImplementation((path: string) => {
        if (path.startsWith("/breeds?")) return Promise.resolve([CRA_BREED]);
        if (path.startsWith("/spell-variants?")) return Promise.resolve([]);
        if (path.startsWith("/spells?")) return Promise.resolve([SPELL_WITH_ICON, SPELL_WITHOUT_ICON]);
        if (path.startsWith("/spell-levels?")) return Promise.resolve([LEVEL]);
        return Promise.resolve([]);
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    mockSiphon.mockResolvedValue({ success: true });
    mockDofusDb();
});

describe("normalizeSpell / extractSpellIconId — iconId dérivé de DofusDB", () => {
    it("remplit iconId depuis le champ iconId ou le motif sort_ de img/imageUrl", () => {
        expect(normalizeSpell({ id: 6267, name: { fr: "Jardinage" }, _level: LEVEL, iconId: 15561 })?.iconId).toBe(
            15561
        );
        expect(
            normalizeSpell({
                id: 6267,
                name: { fr: "Jardinage" },
                _level: LEVEL,
                img: "https://api.dofusdb.fr/img/spells/sort_15561.png",
            })?.iconId
        ).toBe(15561);
        expect(
            normalizeSpell({
                id: 6267,
                name: { fr: "Jardinage" },
                _level: LEVEL,
                imageUrl: "/uploads/assets-dofus/spells/sort_214.webp",
            })?.iconId
        ).toBe(214);
        // Le champ `iconId` positif reste prioritaire sur l'URL.
        expect(
            extractSpellIconId({
                iconId: 15561,
                imageUrl: "https://api.dofusdb.fr/img/spells/sort_214.png",
            })
        ).toBe(15561);
    });

    it("ignore un iconId non positif et un motif sort_0 (aucune icône inventée)", () => {
        expect(
            normalizeSpell({
                id: 15144,
                name: { fr: "Ancrépulsion" },
                _level: LEVEL,
                iconId: -1,
                img: "https://api.dofusdb.fr/img/spells/sort_0.png",
            })
        ).not.toHaveProperty("iconId");
        expect(extractSpellIconId({ iconId: -1, img: "https://api.dofusdb.fr/img/spells/sort_0.png" })).toBeUndefined();
        expect(extractSpellIconId({ imageUrl: "/uploads/assets-dofus/spells/6267.webp" })).toBeUndefined();
    });
});

describe("siphon des grimoires — écriture dans l'espace d'icône", () => {
    it("siphonClassSpellbooksCore écrit `sort_<iconId>.webp` et ignore les sorts sans iconId", async () => {
        const result = await siphonClassSpellbooksCore(undefined, [9], "prod");

        expect(result.icons).toBe(1);
        expect(result.failedIcons).toBe(0);
        expect(mockSiphon).toHaveBeenCalledTimes(1);
        expect(mockSiphon).toHaveBeenCalledWith(
            "https://api.dofusdb.fr/img/spells/sort_15561.png",
            "spells",
            15561,
            false,
            { fileName: "sort_15561.webp" }
        );
    });

    it("warmClassSpellbook écrit `sort_<iconId>.webp` et compte les sorts sans iconId en ignorés", async () => {
        const res = await warmClassSpellbook(9);

        expect(res.success).toBe(true);
        expect(res.data?.iconsSiphoned).toBe(1);
        expect(res.data?.iconsSkipped).toBe(1);
        expect(res.data?.iconsFailed).toBe(0);
        expect(mockSiphon).toHaveBeenCalledTimes(1);
        expect(mockSiphon).toHaveBeenCalledWith(
            "https://api.dofusdb.fr/img/spells/sort_15561.png",
            "spells",
            15561,
            false,
            { fileName: "sort_15561.webp" }
        );
    });
});
