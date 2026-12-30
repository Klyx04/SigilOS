/**
 * Ressources Dofus — refonte Gouache, Encyclopédie locale et détail objet.
 *
 * Gardes de comportement : filtres/tri/pagination purs, budget de filtres borné,
 * actions gardées et 100 % locales (aucun appel DofusDB/DofusDude), pages/illustrations,
 * onglets Gouache et absence de slop.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";

const { mockDb, mockGetUserContext } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        gameItem: { findMany: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn(), count: vi.fn() },
        gameItemSet: { findMany: vi.fn(), findUnique: vi.fn() },
        gameCharacteristic: { findMany: vi.fn() },
        monsterStat: { findMany: vi.fn() },
    },
    mockGetUserContext: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));
vi.mock("@/server/actions/module-actions", () => ({ isModuleEnabled: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/market/referential", () => ({
    loadMarketReferential: vi.fn().mockResolvedValue(new Map()),
    toMarketStatReferentialInput: vi.fn().mockReturnValue({}),
}));

import {
    formatDropPercent,
    matchesEncyclopediaCharacteristic,
    normalizeEncyclopediaFilters,
    paginateEncyclopediaItems,
    sortEncyclopediaItems,
} from "@/lib/ressources/encyclopedia-search";
import { getEncyclopediaItemDetail, searchEncyclopediaItems } from "@/server/actions/encyclopedia-actions";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const MEMBER = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: false,
    isSuperAdmin: false,
    canViewResources: true,
    id: "user-1",
};

beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserContext.mockResolvedValue(MEMBER);
    mockDb.gameItem.findMany.mockResolvedValue([]);
    mockDb.gameItem.count.mockResolvedValue(0);
    mockDb.gameItem.groupBy.mockResolvedValue([]);
    mockDb.gameCharacteristic.findMany.mockResolvedValue([]);
    mockDb.gameItemSet.findMany.mockResolvedValue([]);
});

const FILTER_FILES = [
    "src/components/ressources/ResourcesTabs.tsx",
    "src/components/ressources/ItemSearchPanel.tsx",
    "src/components/ressources/NewsGrid.tsx",
    "src/components/ressources/CreatorsWidget.tsx",
    "src/components/ressources/UsefulLinksGrid.tsx",
    "src/components/ressources/GuidesGrid.tsx",
    "src/app/dashboard/[guildId]/ressources/page.tsx",
];

describe("encyclopédie — filtres, tri et pagination purs", () => {
    it("normalise et borne les filtres (catégorie, niveaux, page, taille)", () => {
        expect(normalizeEncyclopediaFilters({ category: "hack", page: "-4", pageSize: 999, levelMin: 20, levelMax: 10 })).toMatchObject({
            category: "all",
            page: 1,
            pageSize: 48,
            levelMin: 20,
            levelMax: 20,
        });
        const clean = normalizeEncyclopediaFilters({
            q: "  glave  ",
            category: "equipment",
            typeName: "Épée",
            levelMin: 30,
            levelMax: 200,
            characteristicId: 1,
            hasRecipeOnly: true,
            weightMax: 50,
            sort: "name-asc",
        });
        expect(clean).toMatchObject({ q: "glave", category: "equipment", typeName: "Épée", levelMin: 30, levelMax: 200, characteristicId: 1, hasRecipeOnly: true, weightMax: 50, sort: "name-asc" });
        expect(normalizeEncyclopediaFilters({ q: "x".repeat(200) }).q).toHaveLength(80);
    });

    it("filtre les effets natifs par caractéristique et trie/pagine", () => {
        const effects = [{ effectId: 1, characteristic: 1 }, { effectId: 2, characteristic: 99 }];
        expect(matchesEncyclopediaCharacteristic(effects, null)).toBe(true);
        expect(matchesEncyclopediaCharacteristic(effects, 1)).toBe(true);
        expect(matchesEncyclopediaCharacteristic(effects, 5)).toBe(false);
        expect(matchesEncyclopediaCharacteristic(null, 1)).toBe(false);

        const items = [
            { name: "Beta", level: 50, realWeight: 4, priceNpc: 100, updatedAt: "2026-01-02" },
            { name: "Alpha", level: 200, realWeight: 12, priceNpc: 10, updatedAt: "2026-01-01" },
            { name: "Gamma", level: 1, realWeight: 1, priceNpc: 500, updatedAt: "2026-01-03" },
        ];
        expect(sortEncyclopediaItems(items, "level-desc").map((i) => i.name)).toEqual(["Alpha", "Beta", "Gamma"]);
        expect(sortEncyclopediaItems(items, "level-asc").map((i) => i.name)).toEqual(["Gamma", "Beta", "Alpha"]);
        expect(sortEncyclopediaItems(items, "name-asc").map((i) => i.name)).toEqual(["Alpha", "Beta", "Gamma"]);
        expect(sortEncyclopediaItems(items, "weight-desc")[0].name).toBe("Alpha");
        expect(sortEncyclopediaItems(items, "price-desc")[0].name).toBe("Gamma");
        expect(sortEncyclopediaItems(items, "recent")[0].name).toBe("Gamma");

        const paged = paginateEncyclopediaItems(items, 2, 2);
        expect(paged).toMatchObject({ total: 3, page: 2, totalPages: 2 });
        expect(paged.items.map((i) => i.name)).toEqual(["Gamma"]);
        expect(paginateEncyclopediaItems(items, 99, 2).page).toBe(2);
    });

    it("formate les taux de drop sans inventer de 0 %", () => {
        expect(formatDropPercent(0)).toBeNull();
        expect(formatDropPercent(12.5)).toContain("12,5");
        expect(formatDropPercent("0.8")).toContain("0,8");
    });
});

describe("encyclopédie — action locale gardée", () => {
    it("refuse un membre sans canViewResources avant toute lecture", async () => {
        mockGetUserContext.mockResolvedValue({ ...MEMBER, canViewResources: false });
        const res = await searchEncyclopediaItems("123456789012345678", { q: "glave" });
        expect(res.success).toBe(false);
        expect(mockDb.gameItem.findMany).not.toHaveBeenCalled();
    });

    it("rejette les filtres hors bornes au lieu de les clamper silencieusement", async () => {
        const res = await searchEncyclopediaItems("123456789012345678", { pageSize: 999 });
        expect(res.success).toBe(false);
        expect(res.error).toBe("Filtres invalides");
        expect(mockDb.gameItem.findMany).not.toHaveBeenCalled();

        const unknownField = await searchEncyclopediaItems("123456789012345678", { page: 1, hack: true });
        expect(unknownField.success).toBe(false);
        expect(mockDb.gameItem.findMany).not.toHaveBeenCalled();
    });

    it("la fiche objet refuse un membre sans canViewResources avant toute lecture", async () => {
        mockGetUserContext.mockResolvedValue({ ...MEMBER, canViewResources: false });
        const res = await getEncyclopediaItemDetail("123456789012345678", 12345);
        expect(res.success).toBe(false);
        expect(mockDb.gameItem.findUnique).not.toHaveBeenCalled();
    });

    it("ne dépend d'aucun provider externe dans l'action", () => {
        const source = codeOnly("src/server/actions/encyclopedia-actions.ts");
        expect(source).not.toContain("api.dofusdb.fr");
        expect(source).not.toContain("api.dofusdu.de");
        expect(source).not.toContain("fetch(");
        expect(source).toContain("getUserContext(guildId)");
        expect(source).toContain("canViewResources");
        expect(source).toContain('orderBy: { ankamaId: "asc" }');
        expect(source).toContain('orderBy: { monsterId: "asc" }');
        expect(source).toContain("searchInputSchema");
    });

    it("les seeds God de la sélection sont additifs et gardés super-admin", () => {
        const source = codeOnly("src/server/actions/resources-actions.ts");
        const start = source.indexOf("export async function seedCuratedResourceLinks");
        const end = source.indexOf("export async function upsertResourceCategory");
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const seeds = source.slice(start, end);
        expect(seeds).toContain("requireResourcesManage(guildId)");
        expect(seeds).not.toMatch(/\.delete(Many)?\(/);
        expect(seeds).not.toMatch(/\.update(Many)?\(/);
        expect(seeds).toContain("db.resourceLink.create(");
        expect(seeds).toContain("db.contentCreator.create(");
    });
});

describe("ressources — Gouache, recherche locale et détail objet", () => {
    it("la page Ressources passe sous la portée Gouache avec illustration", () => {
        const page = codeOnly("src/app/dashboard/[guildId]/ressources/page.tsx");
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-ressources-page");
        expect(page).toContain("gouache");
        expect(page).toContain("/assets/illustrations/ressources/entete-ressources.webp");
        const illustration = "public/assets/illustrations/ressources/entete-ressources.webp";
        expect(existsSync(illustration)).toBe(true);
        const bytes = readFileSync(illustration);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(statSync(illustration).size).toBeGreaterThan(5_000);
    });

    it("l'onglet Encyclopédie utilise les vraies familles de filtres", () => {
        const panel = codeOnly("src/components/ressources/ItemSearchPanel.tsx");
        for (const label of ["Rechercher", "Catégorie", "Type", "Niveau min", "Niveau max", "Panoplie", "Caractéristique", "Recette uniquement", "Poids max", "Trier par"]) {
            expect(panel.toLowerCase(), `filtre absent : ${label}`).toContain(label.toLowerCase());
        }
        expect(panel).toContain("searchEncyclopediaItems");
        expect(panel).not.toContain("searching");
        expect(panel).toContain("Voir la fiche");
    });

    it("la fiche objet a sa page dédiée avec onglets Obtention / Fabrication / Utilisée dans / Achat PNJ", () => {
        const route = "src/app/dashboard/[guildId]/ressources/encyclopedie/[ankamaId]/page.tsx";
        expect(existsSync(route)).toBe(true);
        const page = codeOnly(route);
        expect(page).toContain("getEncyclopediaItemDetail");
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("<EncyclopediaItemDetail guildId={guildId} detail={result.data} />");
        const tabs = codeOnly("src/lib/ressources/encyclopedia-detail-tabs.ts");
        expect(tabs).toContain("Obtention");
        expect(tabs).toContain("Fabrication");
        expect(tabs).toContain("Utilisée dans (");
        expect(tabs).toContain("Achat / Échange PNJ");
        // Retour visuel immédiat au clic depuis la liste (squelette de route).
        const loading = "src/app/dashboard/[guildId]/ressources/encyclopedie/[ankamaId]/loading.tsx";
        expect(existsSync(loading)).toBe(true);
        expect(codeOnly(loading)).toContain("Chargement de la fiche objet");
    });

    it("les six onglets et widgets gardent le contrat déslop (pas de violet/gradient/flou)", () => {
        const forbidden = ["violet-500", "purple-", "linear-gradient", "radial-gradient", "blur-2xl", "backdrop-blur-2xl", "shadow-2xl", "bg-clip-text", "framer-motion"];
        for (const file of FILTER_FILES) {
            const source = codeOnly(file);
            for (const pattern of forbidden) {
                expect(source, `${file} : ${pattern}`).not.toContain(pattern);
            }
        }
    });

    it("la fiche objet n'affiche pas l'identifiant du monstre comme niveau et le CSS Gouache est présent", () => {
        const detail = codeOnly("src/components/ressources/EncyclopediaItemDetail.tsx");
        expect(detail).not.toContain("Niv. {drop.monsterId}");
        expect(detail).not.toContain("EncyclopediaItemBackLink");
        const css = read("src/app/da-wakfu.css");
        for (const cls of ["da-ressources-header", "da-encyclo-panel", "da-alm-panel", "da-news-featured", "da-creator-card", "da-link-item", "da-guide-card"]) {
            expect(css, `CSS absent : ${cls}`).toContain(cls);
        }
    });

    it("Almanax, Actualités, Créateurs, Liens et Guides sont passés en Gouache", () => {
        for (const file of [
            "src/components/ressources/AlmanaxWidget.tsx",
            "src/components/ressources/NewsGrid.tsx",
            "src/components/ressources/CreatorsWidget.tsx",
            "src/components/ressources/UsefulLinksGrid.tsx",
            "src/components/ressources/GuidesGrid.tsx",
        ]) {
            const source = codeOnly(file);
            expect(source, `${file} : classe Gouache absente`).toMatch(/da-ressources-|da-alm-|da-news-|da-creator-|da-link-|da-guide-/);
        }
    });
});
