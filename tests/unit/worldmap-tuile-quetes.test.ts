/**
 * Lot W-3 — carte du monde : onglet « Quêtes » par tuile HD + durcissement public.
 *
 * Ce que ce test protège :
 *  - l'action `getMapTileQuests` lit les quêtes par `mapId` exact (repli `posX/posY`),
 *    borne la réponse (30 quêtes, 3 objectifs, 300 caractères), valide Zod et refuse
 *    un `guildId` non membre (fail-closed) tout en exposant des données neutres en public ;
 *  - la modale de zone porte l'onglet Quêtes, appelle la nouvelle action et recharge
 *    quand la tuile change (`subAreaId`, `mapId`) ;
 *  - `searchArchimonstresForMap` limite les anonymes par IP et n'auto-guérit plus sans
 *    session ; `getBountiesForMap` cache la liste vide/termes courts ; la route de
 *    localisation borne le nombre d'identifiants demandés ;
 *  - les deux actions quêtes legacy sans garde ont disparu.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockDb, mockAccess, mockGetQuestNpcs, mockGetClientNpcEntry, mockMonsterCatalog, mockLoadSnapshot } = vi.hoisted(() => ({
    mockDb: {
        dofusQuestEntry: { findMany: vi.fn() },
        gameItem: { findMany: vi.fn() },
    },
    mockAccess: vi.fn(),
    mockGetQuestNpcs: vi.fn(),
    mockGetClientNpcEntry: vi.fn(),
    mockMonsterCatalog: vi.fn(),
    mockLoadSnapshot: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/guild-access", () => ({ assertGuildMemberAccess: mockAccess }));
vi.mock("@/server/game/npc-catalog", () => ({
    getClientQuestNpcs: mockGetQuestNpcs,
    getClientNpcEntry: mockGetClientNpcEntry,
}));
vi.mock("@/lib/monster-catalog", () => ({ loadClientMonsterCatalog: mockMonsterCatalog }));
vi.mock("@/server/game/quest-tile-snapshot", () => ({ loadQuestTileSnapshotIndex: mockLoadSnapshot }));

import { getMapTileQuests } from "@/server/actions/map-tile-actions";
import { GET as getLocation } from "@/app/api/worldmap/location/route";

const LONG_TEXT = "A".repeat(420);

const makeRow = (overrides: Record<string, unknown> = {}) => ({
    id: "quest-1",
    name: "La quête de la tuile",
    zone: "Astrub",
    npcSubArea: "Astrub",
    questType: "QUEST",
    stepOrder: 2,
    mapId: 1234,
    posX: 5,
    posY: -2,
    isDungeon: false,
    isOptional: false,
    objectives: [
        { text: { fr: "Parler au PNJ de la tuile" }, mapId: 1234 },
        { text: { fr: "Objectif sur une autre tuile" }, mapId: 9999 },
        "Objectif historique sans mapId",
        { title: "Titre", text: LONG_TEXT, mapId: 1234 },
        { text: "Quatrième objectif ignoré", mapId: 1234 },
    ],
    chain: {
        sectionName: "Quêtes principales",
        sectionType: "MAIN_CHAIN",
        dofus: {
            name: "Dofus de test",
            nameShort: "Test",
            imageUrl: "/images/dofus/test.png",
            color: "#ffcc00",
            slug: "dofus-test",
            extraSecret: "ne doit pas sortir",
        },
    },
    // Champs de progression guilde : jamais exposés par le DTO public.
    playerProgress: [{ guildId: "guild-secret" }],
    ...overrides,
});

beforeEach(() => {
    vi.clearAllMocks();
    mockAccess.mockResolvedValue({ ok: true });
    mockGetQuestNpcs.mockResolvedValue([]);
    mockGetClientNpcEntry.mockResolvedValue(null);
    mockMonsterCatalog.mockResolvedValue([]);
    mockDb.gameItem.findMany.mockResolvedValue([]);
    mockLoadSnapshot.mockResolvedValue(null);
});

describe("getMapTileQuests — quêtes d'une tuile", () => {
    it("renvoie les quêtes du mapId exact avec un select strict et des objectifs locaux bornés", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([makeRow()]);

        const res = await getMapTileQuests({ mapId: 1234, isPublic: true });
        expect(res.success).toBe(true);
        expect(res.data?.total).toBe(1);
        expect(res.data?.quests).toHaveLength(1);

        const call = mockDb.dofusQuestEntry.findMany.mock.calls[0][0];
        expect(call.where).toEqual({ mapId: 1234 });
        expect(call.take).toBe(30);
        expect(Object.keys(call.select).sort()).toEqual([
            "chain",
            "dofusdbId",
            "externalRef",
            "id",
            "isDungeon",
            "isOptional",
            "mapId",
            "name",
            "npcName",
            "npcSubArea",
            "objectives",
            "posX",
            "posY",
            "questType",
            "stepOrder",
            "zone",
        ]);
        expect(Object.keys(call.select.chain.select.dofus.select).sort()).toEqual([
            "color",
            "imageUrl",
            "name",
            "nameShort",
            "slug",
        ]);

        const quest = res.data!.quests[0];
        expect(quest.name).toBe("La quête de la tuile");
        expect(quest.chain?.dofus?.name).toBe("Dofus de test");
        expect(quest.chain?.dofus?.slug).toBe("dofus-test");
        expect(quest.chain?.sectionName).toBe("Quêtes principales");

        // Objectif d'une autre tuile exclu, max 3, texte borné à 300 caractères.
        expect(quest.objectives).toHaveLength(3);
        expect(quest.objectives[0].text).toContain("Parler au PNJ");
        expect(quest.objectives[1].text).toContain("Objectif historique");
        expect(quest.objectives[2].title).toBe("Titre");
        expect(quest.objectives[2].text.length).toBeLessThanOrEqual(300);
        expect(quest.objectives.some((o) => o.text.includes("autre tuile"))).toBe(false);

        // Données neutres : aucun champ de progression guilde ni champ secret.
        const serialized = JSON.stringify(res.data);
        expect(serialized).not.toContain("playerProgress");
        expect(serialized).not.toContain("guild-secret");
        expect(serialized).not.toContain("extraSecret");
        expect(mockAccess).not.toHaveBeenCalled();
    });

    it("résout les jetons bruts des objectifs en noms locaux (plus de {npc,…}/{item,…})", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([
            makeRow({
                objectives: [
                    { text: { fr: "Ramener à {npc,4199} : x1 {item,19396}" }, mapId: 1234 },
                    { text: "Vaincre x1 {monster,4444}", mapId: 1234 },
                    { text: "Aller sur {map,169083906::Installations des Steamers} et voir {subarea,10}", mapId: 1234 },
                ],
            }),
        ]);
        mockGetClientNpcEntry.mockResolvedValue({ id: 4199, name: "Gobo le forgeron" });
        mockDb.gameItem.findMany.mockResolvedValue([{ ankamaId: 19396, name: "Nécronyx brut" }]);
        mockMonsterCatalog.mockResolvedValue([{ monsterId: 4444, name: "Bouftou" }]);

        const res = await getMapTileQuests({ mapId: 1234, isPublic: true });
        expect(res.success).toBe(true);
        const texts = res.data!.quests[0].objectives.map((objective) => objective.text);
        expect(texts[0]).toBe("Ramener à Gobo le forgeron : x1 Nécronyx brut");
        expect(texts[1]).toBe("Vaincre x1 Bouftou");
        expect(texts[2]).toBe("Aller sur Installations des Steamers et voir Village d'Amakna");
        expect(JSON.stringify(texts)).not.toMatch(/\{(?:npc|item|monster|map|subarea),/);
    });

    it("remplace un jeton introuvable par un libellé générique, sans identifiant brut", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([
            makeRow({
                objectives: [{ text: "Parler à {npc,999999} et ramener {item,888888}", mapId: 1234 }],
            }),
        ]);
        const res = await getMapTileQuests({ mapId: 1234, isPublic: true });
        expect(res.data!.quests[0].objectives[0].text).toBe("Parler à un PNJ et ramener un objet");
    });

    it("borne les résultats à 30 même si la source en renvoie davantage", async () => {
        const many = Array.from({ length: 45 }, (_, index) =>
            makeRow({ id: `quest-${index}`, name: `Quête ${index}` }),
        );
        mockDb.dofusQuestEntry.findMany.mockResolvedValue(many);

        const res = await getMapTileQuests({ mapId: 1234, isPublic: true });
        expect(res.success).toBe(true);
        expect(res.data!.quests).toHaveLength(30);
        expect(res.data!.total).toBe(30);
        expect(mockDb.dofusQuestEntry.findMany.mock.calls[0][0].take).toBe(30);
    });

    it("replie sur posX/posY seulement quand mapId ne renvoie rien", async () => {
        mockDb.dofusQuestEntry.findMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([makeRow({ mapId: null, posX: 10, posY: -20 })]);

        const res = await getMapTileQuests({ mapId: 1234, posX: 10, posY: -20, isPublic: true });
        expect(res.success).toBe(true);
        expect(res.data!.quests).toHaveLength(1);
        expect(mockDb.dofusQuestEntry.findMany).toHaveBeenCalledTimes(2);
        expect(mockDb.dofusQuestEntry.findMany.mock.calls[0][0].where).toEqual({ mapId: 1234 });
        expect(mockDb.dofusQuestEntry.findMany.mock.calls[1][0].where).toEqual({ posX: 10, posY: -20 });
        expect(mockDb.dofusQuestEntry.findMany.mock.calls[1][0].take).toBe(30);
    });

    it("ne fait pas de repli positions quand mapId a déjà des résultats", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([makeRow()]);
        const res = await getMapTileQuests({ mapId: 1234, posX: 5, posY: -2, isPublic: true });
        expect(res.success).toBe(true);
        expect(mockDb.dofusQuestEntry.findMany).toHaveBeenCalledTimes(1);
    });

    it("valide l'entrée avec Zod (bornes mapId, posX/posY, guildId)", async () => {
        for (const input of [
            { mapId: 0 },
            { mapId: -5 },
            { mapId: 2_000_000_001 },
            { mapId: 123, guildId: "g".repeat(81) },
            { mapId: 123, posX: 99_999 },
            { mapId: 123, posY: -99_999 },
            { mapId: 123, subAreaId: 0 },
        ]) {
            const res = await getMapTileQuests(input as any);
            expect(res.success).toBe(false);
        }
        expect(mockDb.dofusQuestEntry.findMany).not.toHaveBeenCalled();
    });

    it("sans localisation valide : réponse vide sans requête", async () => {
        const res = await getMapTileQuests({ isPublic: true });
        expect(res).toEqual({ success: true, data: { quests: [], total: 0 } });
        expect(mockDb.dofusQuestEntry.findMany).not.toHaveBeenCalled();
    });

    it("refuse un guildId non membre quand isPublic est absent (fail-closed)", async () => {
        mockAccess.mockResolvedValue({ ok: false, error: "Accès refusé." });
        const res = await getMapTileQuests({ mapId: 1234, guildId: "guild-1" });
        expect(res).toEqual({ success: false, error: "Accès refusé." });
        expect(mockAccess).toHaveBeenCalledWith("guild-1");
        expect(mockDb.dofusQuestEntry.findMany).not.toHaveBeenCalled();
    });

    it("panne de la garde d'appartenance : refus sans exception", async () => {
        mockAccess.mockRejectedValue(new Error("db down"));
        const res = await getMapTileQuests({ mapId: 1234, guildId: "guild-1" });
        expect(res).toEqual({ success: false, error: "Accès refusé." });
        expect(mockDb.dofusQuestEntry.findMany).not.toHaveBeenCalled();
    });

    it("membre authentifié : la lecture reste neutre et ne fuit aucune donnée de guilde", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([makeRow()]);
        const res = await getMapTileQuests({ mapId: 1234, guildId: "guild-1" });
        expect(res.success).toBe(true);
        expect(mockAccess).toHaveBeenCalledWith("guild-1");
        expect(JSON.stringify(res.data)).not.toContain("guild-1");
    });

    it("isPublic vrai court-circuite la garde même si un guildId est fourni", async () => {
        mockAccess.mockResolvedValue({ ok: false, error: "Accès refusé." });
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([]);
        const res = await getMapTileQuests({ mapId: 1234, guildId: "guild-1", isPublic: true });
        expect(res.success).toBe(true);
        expect(mockAccess).not.toHaveBeenCalled();
    });

    it("avec worldId : interroge en une requête bornée tuile, carte, coords et mapId", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([
            makeRow({ id: "q-1", name: "Six pieds sous terre", mapId: 191105026, posX: 5, posY: -18 }),
            makeRow({ id: "q-2", name: "Perdu dans le temps", mapId: 191105026, posX: 5, posY: -18 }),
        ]);

        const res = await getMapTileQuests({
            mapId: 191105026,
            posX: 5,
            posY: -18,
            worldId: 1,
            isPublic: true,
        });
        expect(res.success).toBe(true);
        expect(res.data?.quests).toHaveLength(2);
        expect(mockDb.dofusQuestEntry.findMany).toHaveBeenCalledTimes(1);

        const call = mockDb.dofusQuestEntry.findMany.mock.calls[0][0];
        expect(call.take).toBe(60);
        expect(Object.keys(call.select).sort()).toEqual([
            "chain",
            "dofusdbId",
            "externalRef",
            "id",
            "isDungeon",
            "isOptional",
            "mapId",
            "name",
            "npcName",
            "npcSubArea",
            "objectives",
            "posX",
            "posY",
            "questType",
            "stepOrder",
            "zone",
        ]);
        const or = call.where.OR as Array<Record<string, unknown>>;
        expect(or).toEqual(
            expect.arrayContaining([
                { tileKeys: { has: "1:5:-18" } },
                { tileKeys: { has: "map:191105026" } },
                { mapId: 191105026 },
                { coords: { equals: { x: 5, y: -18, worldId: 1 } } },
                { coords: { equals: { x: 5, y: -18 } } },
                { mapId: { in: [191105026] } },
            ]),
        );
        // Aucune donnée de guilde ni champ interne dans le DTO.
        expect(JSON.stringify(res.data)).not.toContain("guild-secret");
    });

    it("avec worldId : déduplique les quêtes répétées et garde les objectifs locaux de la tuile", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([
            makeRow({
                id: "q-1",
                name: "Même quête",
                mapId: 191105026,
                objectives: [
                    { text: { fr: "Objectif local" }, mapId: 191105026 },
                    { text: { fr: "Objectif voisin" }, mapId: 999_999 },
                    "Objectif texte",
                    { text: "Quatrième ignoré", mapId: 191105026 },
                ],
            }),
            makeRow({ id: "q-2", name: "meme quete" }),
            makeRow({ id: "q-3", name: "Même quête" }),
            makeRow({ id: "q-4", name: "Autre quête" }),
        ]);

        const res = await getMapTileQuests({
            mapId: 191105026,
            posX: 5,
            posY: -18,
            worldId: 1,
            isPublic: true,
        });
        expect(res.success).toBe(true);
        expect(res.data?.quests.map((quest) => quest.name)).toEqual(["Même quête", "Autre quête"]);
        expect(res.data?.quests[0]?.objectives.map((objective) => objective.text)).toEqual([
            "Objectif local",
            "Objectif texte",
            "Quatrième ignoré",
        ]);
    });

    it("avec worldId : sans mapId, la tuile seule suffit à retrouver des quêtes", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([
            makeRow({ id: "q-1", mapId: 191105026, posX: 5, posY: -18 }),
        ]);
        const res = await getMapTileQuests({ posX: 5, posY: -18, worldId: 1, isPublic: true });
        expect(res.success).toBe(true);
        expect(res.data?.total).toBe(1);
        const call = mockDb.dofusQuestEntry.findMany.mock.calls[0][0];
        const or = call.where.OR as Array<Record<string, unknown>>;
        expect(or).toEqual(
            expect.arrayContaining([
                { tileKeys: { has: "1:5:-18" } },
                { coords: { equals: { x: 5, y: -18, worldId: 1 } } },
                { mapId: { in: [191105026] } },
            ]),
        );
        expect(or.some((clause) => "mapId" in clause && clause.mapId === 191105026)).toBe(false);
    });

    it("avec worldId : ajoute les quêtes du snapshot client, liens DPLN/DofusDB et PNJ sans doublon", async () => {
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([
            makeRow({ id: "q-1", name: "Six pieds sous terre", dofusdbId: 1976, npcName: "Gasdaure" }),
        ]);
        mockGetQuestNpcs.mockImplementation(async (questId: number) =>
            questId === 1976
                ? [{ npcId: 123, name: "Gasdaure", roles: ["giver"], known: true }]
                : [],
        );
        mockLoadSnapshot.mockResolvedValue({
            byKey: new Map([["1:5:-18", [1976, 999]]]),
            quests: new Map([
                [1976, { id: 1976, name: "Six pieds sous terre", levelMin: 20, levelMax: 20, type: 0, repeatType: 0, isEvent: false }],
                [999, { id: 999, name: "Quête du catalogue", levelMin: 10, levelMax: 20, type: 2, repeatType: 0, isEvent: false }],
            ]),
        });

        const res = await getMapTileQuests({
            mapId: 191105026,
            posX: 5,
            posY: -18,
            worldId: 1,
            isPublic: true,
        });
        expect(res.success).toBe(true);
        expect(res.data?.quests.map((quest) => quest.name)).toEqual([
            "Six pieds sous terre",
            "Quête du catalogue",
        ]);

        const [dofusQuest, catalogueQuest] = res.data!.quests;
        expect(dofusQuest.origin).toBe("dofus");
        expect(dofusQuest.npcs).toEqual([{ npcId: 123, name: "Gasdaure", roles: ["Donneur"] }]);
        expect(dofusQuest.noobsUrl).toMatch(/^https:\/\/www\.dofuspourlesnoobs\.com\//);
        expect(dofusQuest.dofusDbUrl).toBe("https://dofusdb.fr/fr/database/quest/1976");

        expect(catalogueQuest).toMatchObject({
            id: "game-999",
            origin: "catalogue",
            questTypeKey: "principale",
            levelMin: 10,
            levelMax: 20,
            dofusDbUrl: "https://dofusdb.fr/fr/database/quest/999",
        });
        expect(catalogueQuest.noobsUrl).toMatch(/^https:\/\/www\.dofuspourlesnoobs\.com\//);
        expect(JSON.stringify(res.data)).not.toContain("guild-secret");
    });

    it("borne aussi le worldId dans Zod", async () => {
        for (const worldId of [0, -1, 1_000, 12.5]) {
            const res = await getMapTileQuests({ mapId: 1234, worldId, isPublic: true } as any);
            expect(res.success).toBe(false);
        }
        expect(mockDb.dofusQuestEntry.findMany).not.toHaveBeenCalled();
    });

    it("refuse le (0,0) nu du monde 1 sans interroger la base", async () => {
        const res = await getMapTileQuests({ posX: 0, posY: 0, worldId: 1, isPublic: true });
        expect(res).toEqual({ success: true, data: { quests: [], total: 0 } });
        expect(mockDb.dofusQuestEntry.findMany).not.toHaveBeenCalled();
    });
});

describe("gardes de source — W-3", () => {
    const modal = readFileSync("src/components/worldmap/ZoneDetailModal.tsx", "utf8");
    const actions = readFileSync("src/server/actions/game-data-actions.ts", "utf8");
    const locationRoute = readFileSync("src/app/api/worldmap/location/route.ts", "utf8");

    it("la modale de zone a un onglet Quêtes, appelle la nouvelle action et dépend de la tuile", () => {
        expect(modal).toMatch(/TabsTrigger value="quetes"/);
        expect(modal).toMatch(/TabsContent value="quetes"/);
        expect(modal).toContain("getMapTileQuests(");
        expect(modal).toContain("Aucune quête référencée sur cette tuile");
        expect(modal).toContain("/assets/dofus/icons/quest.png");
        // Rechargement quand on change de tuile : sous-zone et mapId dans les dépendances.
        expect(modal).toMatch(/useEffect\(\(\) => \{[\s\S]*?\},\s*\[[^\]]*subAreaId[^\]]*resolvedMapId[^\]]*\]\);/);
        // Mode public : le lien interne est conditionné par isGuildMode.
        expect(modal).toMatch(/isGuildMode && guildId/);
        // La tuile transmet le monde (désambiguïsation des coordonnées) et gère l'erreur.
        expect(modal).toMatch(/getMapTileQuests\(\{[\s\S]*?worldId,/);
        expect(modal).toContain("Quêtes indisponibles pour cette tuile");
        expect(modal).toContain("certaines tuiles peuvent rester vides");
        // Liens sources + PNJ + icône de type de quête, y compris en carte publique.
        expect(modal).toContain("SourceLinkIcon");
        expect(modal).toContain("NpcBadge");
        expect(modal).toContain("questTypeIconPath(quest.questTypeKey)");
        expect(modal).toContain("{quest.noobsUrl &&");
        expect(modal).toContain("{quest.dofusDbUrl &&");
        expect(modal).toContain('rel="noopener noreferrer"');
    });

    it("searchArchimonstresForMap limite les anonymes par IP et n'upsert plus sans session", () => {
        const start = actions.indexOf("export async function searchArchimonstresForMap");
        const body = actions.slice(start, actions.indexOf("export async function getArchimonstresByFilter", start));
        expect(body).toContain("normalizeClientIp");
        expect(body).toMatch(/x-real-ip/);
        expect(body).toMatch(/map:search:ip:/);
        expect(body).toMatch(/if \(dofusdbId && userId\)/);
        expect(body).toMatch(/rawQuery\.length > 60/);
        // L'IP ne part jamais dans les logs.
        expect(body).not.toMatch(/logger\.[a-z]+\([^)]*\bip\b/i);
    });

    it("getBountiesForMap met en cache la liste vide / termes courts", () => {
        const start = actions.indexOf("export async function getBountiesForMap");
        const body = actions.slice(start, actions.indexOf("export async function getArchimonstres", start));
        expect(body).toContain("withCache(");
        expect(body).toMatch(/worldmap:bounties:all/);
        expect(body).toMatch(/,\s*60\s*,/);
        expect(body).toMatch(/term\.length < 2/);
    });

    it("la route de localisation borne le nombre d'identifiants demandés", async () => {
        expect(locationRoute).toMatch(/MAX_LOCATION_IDS\s*=\s*50/);
        expect(locationRoute).toMatch(/> MAX_LOCATION_IDS/);

        const tooManyMaps = Array.from({ length: 51 }, (_, i) => i + 1).join(",");
        const res = await getLocation(new NextRequest(`http://localhost/api/worldmap/location?map=${tooManyMaps}&world=1`));
        expect(res.status).toBe(400);
        const payload = await res.json();
        expect(payload.success).toBe(false);
    });

    it("les actions quêtes legacy sans garde sont supprimées", () => {
        expect(actions).not.toContain("export async function getQuestsByZone");
        expect(actions).not.toContain("export async function getQuestsAndGuidesByPosition");
    });
});
