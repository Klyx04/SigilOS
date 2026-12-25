/**
 * Passe E — en mode client, `getMonsterStats` ne touche jamais DofusDB :
 * la fiche locale `MonsterStat` fait foi (hors Vitest), sinon repli bestiaire local
 * `unity-bestiary.json` sans écriture, sinon échec explicite.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { getMonsterStats } from "@/lib/monster-stats-core";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("getMonsterStats — mode client", () => {
    it("sert le bestiaire local sans aucun appel réseau quand aucune fiche n'est en base", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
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
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
        const fetchSpy = vi.fn(() => Promise.reject(new Error("réseau interdit")));
        vi.stubGlobal("fetch", fetchSpy);

        const res = await getMonsterStats("Monstre Inexistant XYZ 999");
        expect(res.success).toBe(false);
        expect(res.error).toContain("source client");
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});
