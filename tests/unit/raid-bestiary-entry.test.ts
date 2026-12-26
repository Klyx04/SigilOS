/**
 * Bestiaire compact de raid — lu depuis la fiche locale (catalogue client synchronisé,
 * repli statique), plus jamais directement le seul JSON statique.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetLocalMonsterFiche } = vi.hoisted(() => ({
    mockGetLocalMonsterFiche: vi.fn(),
}));

vi.mock("@/lib/monster-stats-core", () => ({
    getLocalMonsterFiche: (...args: unknown[]) => mockGetLocalMonsterFiche(...args),
}));
vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { getRaidBestiaryEntry } from "@/server/actions/monster-spell-actions";

beforeEach(() => {
    vi.clearAllMocks();
});

describe("getRaidBestiaryEntry — fiche locale", () => {
    it("mappe la fiche client (paliers, résistances, caractéristiques, sorts, passif)", async () => {
        mockGetLocalMonsterFiche.mockResolvedValue({
            monsterId: 8333,
            name: "Mureine",
            source: "siphon",
            documented: true,
            data: {
                grades: [
                    {
                        level: 1800,
                        lifePoints: 51000,
                        actionPoints: 18,
                        movementPoints: 6,
                        resists: { neutral: 30, earth: 10, fire: 20, water: 30, air: 40 },
                        carac: { strength: 800, intelligence: 700, chance: 600, agility: 500 },
                        apDodge: 150,
                        mpDodge: 264,
                    },
                ],
                spells: [
                    {
                        id: 32239,
                        name: "Disperssssion",
                        iconId: 11794,
                        apCost: 4,
                        minRange: 1,
                        range: 10,
                        effects: ["71 à 80 dommages Eau", "Invoque : 8334"],
                    },
                ],
                passive: { name: "Impératrice" },
            },
        });

        const res = await getRaidBestiaryEntry("mureine");
        expect(res.success).toBe(true);
        expect(mockGetLocalMonsterFiche).toHaveBeenCalledWith("mureine");
        expect(res.data).toMatchObject({
            slug: "mureine",
            monsterId: 8333,
            name: "Mureine",
            lifePoints: 51000,
            actionPoints: 18,
            movementPoints: 6,
            resistances: { neutral: 30, earth: 10, fire: 20, water: 30, air: 40 },
            damageStats: { earth: 800, fire: 700, water: 600, air: 500 },
            dodgeAp: 150,
            dodgeMp: 264,
            imageUrl: "/api/assets-dofus/monsters/8333",
            passiveName: "Impératrice",
        });
        expect(res.data?.spells).toEqual([
            {
                id: 32239,
                name: "Disperssssion",
                iconId: 11794,
                apCost: 4,
                minRange: 1,
                range: 10,
                effects: ["71 à 80 dommages Eau", "Invoque : 8334"],
            },
        ]);
    });

    it("renvoie null si le slug ne résout pas et refuse un slug vide", async () => {
        mockGetLocalMonsterFiche.mockResolvedValue(null);
        expect(await getRaidBestiaryEntry("inconnu-xyz")).toEqual({ success: true, data: null });
        expect(await getRaidBestiaryEntry("   ")).toEqual({ success: false, error: "Slug invalide" });
    });
});
