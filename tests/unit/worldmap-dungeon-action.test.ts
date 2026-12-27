/**
 * Résolution exacte d'une fiche de donjon / Titan depuis la carte du monde.
 *
 * Ce que ce test protège :
 *  - Titan Zuhul reconnu par `dofusdbId` (8427), fiche complète et salle sans Gargandyas ;
 *  - suppléant Aventure (221–225) fusionné et ciblé sans changement de fiche ;
 *  - liens exacts : public `/boss/<slug>` et interne `?view=titans&titan=<slug>` ;
 *  - liens internes fermés sans appartenance de guilde (fail-closed) ;
 *  - repli du lien interne d'un Titan sans ligne `Titan` sur la fiche du donjon.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb, mockAccess, mockGetLocalMonsterFiche } = vi.hoisted(() => ({
    mockDb: {
        titan: { findMany: vi.fn() },
        dungeon: { findMany: vi.fn() },
    },
    mockAccess: vi.fn(),
    mockGetLocalMonsterFiche: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/guild-access", () => ({ assertGuildMemberAccess: mockAccess }));
vi.mock("@/lib/monster-stats-core", () => ({ getLocalMonsterFiche: mockGetLocalMonsterFiche }));

import { getWorldmapDungeonFiche } from "@/server/actions/worldmap-dungeon-actions";

const TITANS = [
    {
        id: "titan-zuhul",
        slug: "zuhul-gardien-de-la-source",
        name: "Zuhul, gardien de la Source",
        zone: "La Source",
        mapName: "Pinacle du Temple",
        level: 200,
        dofusdbId: 8427,
    },
];

const row = (id: string, slug: string, name: string, bossName: string, level: number, dofusdbId: number) => ({
    id,
    slug,
    name,
    bossName,
    level,
    dofusdbId,
    isAnomalyBoss: false,
    isRaidBoss: false,
    isExpedition: false,
});

const DUNGEONS = [
    row("db-207", "gargandyas", "Temple de Gargandyas", "Gargandyas", 200, 207),
    row("db-208", "zuhul-le-gardien", "Pinacle du Temple", "Zuhul le Gardien", 200, 208),
    row("db-221", "zuhul-le-gardien-2", "Pinacle du Temple (Aventure)", "Zuhul le Gardien", 40, 221),
    row("db-213", "melancolie-de-la-vagabonde", "Cachette du Vent Voyageur (Aventure)", "Mélancolie de la Vagabonde", 30, 213),
    row("db-214", "cachette-du-vent-voyageur", "Cachette du Vent Voyageur", "Mélancolie de la Vagabonde", 200, 214),
];

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.titan.findMany.mockResolvedValue(TITANS);
    mockDb.dungeon.findMany.mockResolvedValue(DUNGEONS);
    mockGetLocalMonsterFiche.mockResolvedValue(null);
    mockAccess.mockResolvedValue({ ok: true });
});

describe("getWorldmapDungeonFiche — clics carte du monde", () => {
    it("Pinacle du Temple (208) : Titan Zuhul, modes Normal/Aventure, liens exacts", async () => {
        const res = await getWorldmapDungeonFiche({ dungeonId: 208, guildId: "guild-1" });
        expect(res.success).toBe(true);
        const d = res.data!;
        expect(d.kind).toBe("titan");
        expect(d.boss?.id).toBe(8427);
        expect(d.boss?.isTitan).toBe(true);
        expect(d.titan?.slug).toBe("zuhul-gardien-de-la-source");
        expect(d.modes.map((m) => [m.mode, m.level, m.primaryId])).toEqual([
            ["normal", 200, 208],
            ["adventure", 40, 221],
        ]);
        expect(d.publicHref).toBe("/boss/zuhul-gardien-de-la-source");
        expect(d.internalHref).toBe("/dashboard/guild-1/encyclopedie?onglet=titans&titan=zuhul-gardien-de-la-source");
        expect(d.location.zoneLabel).toBe("La Source");
        const roomIds = d.roomMonsters.map((m) => m.id);
        expect(roomIds).toContain(8427);
        expect(roomIds).not.toContain(8062);
        expect(mockAccess).toHaveBeenCalledWith("guild-1");
    });

    it("carte publique : aucune garde appelée et aucun lien interne", async () => {
        const res = await getWorldmapDungeonFiche({ dungeonId: 208, isPublic: true });
        expect(res.success).toBe(true);
        expect(res.data!.publicHref).toBe("/boss/zuhul-gardien-de-la-source");
        expect(res.data!.internalHref).toBeNull();
        expect(res.data!.createGroupHref).toBeNull();
        expect(mockAccess).not.toHaveBeenCalled();
    });

    it("copie Aventure 222 : même fiche Titan, mode Aventure ciblé", async () => {
        const res = await getWorldmapDungeonFiche({ dungeonId: 222, isPublic: true });
        expect(res.success).toBe(true);
        const d = res.data!;
        expect(d.isAdventure).toBe(true);
        expect(d.kind).toBe("titan");
        expect(d.canonicalDungeonId).toBe(221);
        expect(d.titan?.slug).toBe("zuhul-gardien-de-la-source");
        expect(d.modes.find((m) => m.selected)?.mode).toBe("adventure");
        expect(d.roomMonsters.map((m) => m.id)).toEqual([8427]);
    });

    it("un autre Titan (Gargandyas 207) sans ligne Titan garde un lien interne de repli", async () => {
        const res = await getWorldmapDungeonFiche({ dungeonId: 207, guildId: "guild-1" });
        expect(res.success).toBe(true);
        const d = res.data!;
        expect(d.kind).toBe("titan");
        expect(d.titan).toBeNull();
        expect(d.publicHref).toBe("/boss/gargandyas");
        expect(d.internalHref).toBe("/dashboard/guild-1/encyclopedie?onglet=boss&dungeon=gargandyas");
    });

    it("donjon classique en Aventure (213) : fiche de donjon ciblée par son slug", async () => {
        const res = await getWorldmapDungeonFiche({ dungeonId: 213, isPublic: true });
        expect(res.success).toBe(true);
        const d = res.data!;
        expect(d.kind).toBe("dungeon");
        expect(d.isAdventure).toBe(true);
        expect(d.boss?.id).toBe(8426);
        expect(d.publicHref).toBe("/boss/melancolie-de-la-vagabonde");
        expect(d.modes.map((m) => m.mode)).toEqual(["normal", "adventure"]);
    });

    it("refus d'appartenance : erreur, aucun lien interne fabriqué", async () => {
        mockAccess.mockResolvedValue({ ok: false, error: "Accès refusé." });
        const res = await getWorldmapDungeonFiche({ dungeonId: 208, guildId: "guild-1" });
        expect(res).toEqual({ success: false, error: "Accès refusé." });
    });

    it("panne de la garde : fail-closed sans exception", async () => {
        mockAccess.mockRejectedValue(new Error("db down"));
        const res = await getWorldmapDungeonFiche({ dungeonId: 208, guildId: "guild-1" });
        expect(res).toEqual({ success: false, error: "Accès refusé." });
    });
});
