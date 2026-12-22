import { describe, expect, it } from "vitest";
import {
    defaultGigalodonObjectives,
    defaultJardinObjectives,
    defaultObjectivesForRaid,
    defaultRaidCoopState,
    liveAlertLevelForRaid,
    liveScoreOf,
    mergeRaidCoopState,
    raidCoopKey,
    raidCoopPatchSchema,
    raidLiveDurationMs,
} from "@/lib/raid-live";
import { RAIDS_DATA, RAIDS_DATA_EN } from "@/lib/raid-overlay-data";

describe("Lot 5 — raid-live (durée par raid, score sans double-compte, coop Redis)", () => {
    it("donne 60 min pour Gigalodon et 120 min pour Jardin Éternel", () => {
        expect(raidLiveDurationMs("gigalodon")).toBe(60 * 60 * 1000);
        expect(raidLiveDurationMs("jardin-eternel")).toBe(120 * 60 * 1000);
        expect(raidLiveDurationMs("jardin")).toBe(120 * 60 * 1000);
    });

    it("supprime le double-compte depot-10k sur Gigalodon", () => {
        const list = defaultGigalodonObjectives();
        const depot = list.find((o) => o.id === "depot-10k");
        expect(depot?.points).toBe(0);
        const total = list.reduce((sum, o) => sum + o.points, 0);
        expect(total).toBe(31000);
    });

    it("fournit des objectifs chiffrés (50 000 pts) par défaut pour Jardin Éternel sans stepTitles", () => {
        const list = defaultJardinObjectives();
        expect(list.length).toBeGreaterThanOrEqual(10);
        const maxScore = list.reduce((sum, o) => sum + o.points, 0);
        expect(maxScore).toBe(50000);

        const viaFactory = defaultObjectivesForRaid("jardin-eternel");
        expect(viaFactory.length).toBe(list.length);
        expect(liveScoreOf(viaFactory.map((o) => ({ ...o, done: true })))).toBe(50000);
    });

    it("adapte les paliers d'alerte proportionnellement à la durée du raid", () => {
        const t0 = 1_000_000;
        expect(liveAlertLevelForRaid(t0, "jardin-eternel", t0 + 20 * 60 * 1000)).toBe("ok");
        expect(liveAlertLevelForRaid(t0, "jardin-eternel", t0 + 35 * 60 * 1000)).toBe("warn15");
        expect(liveAlertLevelForRaid(t0, "jardin-eternel", t0 + 65 * 60 * 1000)).toBe("warn30");
        expect(liveAlertLevelForRaid(t0, "jardin-eternel", t0 + 95 * 60 * 1000)).toBe("alert45");
        expect(liveAlertLevelForRaid(t0, "jardin-eternel", t0 + 120 * 60 * 1000)).toBe("ended");
    });

    it("valide le state coop Redis borné et cloisonné par guildId + eventId", () => {
        expect(raidCoopKey("guild123", "evt456")).toBe("raid-live:coop:guild123:evt456");

        const valid = raidCoopPatchSchema.safeParse({
            eventId: "cltest123456",
            jardinHp: 17,
            pinceHolder: "PandaLead",
            execrabeShapes: ["carré", "triangle", "", "cercle"],
        });
        expect(valid.success).toBe(true);

        const badHp = raidCoopPatchSchema.safeParse({
            eventId: "cltest123456",
            jardinHp: 25,
        });
        expect(badHp.success).toBe(false);

        const badShapes = raidCoopPatchSchema.safeParse({
            eventId: "cltest123456",
            execrabeShapes: ["a", "b", "c", "d", "e"],
        });
        expect(badShapes.success).toBe(false);

        const base = defaultRaidCoopState();
        const next = mergeRaidCoopState(base, {
            jardinHp: 18,
            pinceHolder: "Tanky",
            execrabeShapes: ["étoile", "", "", ""],
        });
        expect(next.jardinHp).toBe(18);
        expect(next.pinceHolder).toBe("Tanky");
        expect(next.execrabeShapes).toEqual(["étoile", "", "", ""]);
    });
});

describe("Lot 5 — véracité raid-overlay-data (FR + EN)", () => {
    for (const [locale, raids] of [["fr", RAIDS_DATA], ["en", RAIDS_DATA_EN]] as const) {
        it(`[${locale}] Gigalodon : Nébuleux T1 & T3 (jamais T2) et Enutrof nuancé`, () => {
            const step8 = raids.gigalodon.steps.find((s) => s.id === "step-8")!;
            expect(step8.strategy[1]).not.toMatch(/N[eé]buleux|Nebulous/i);
            expect(step8.strategy[0]).toMatch(/N[eé]buleux|Nebulous/i);
            expect(step8.strategy[2]).toMatch(/N[eé]buleux|Nebulous/i);
            // Respecte le verrou existant raid-bestiary.test.ts (roublard retiré volontairement)
            const enu = raids.gigalodon.burstOpti?.classes.find((c) => c.classId === "enutrof");
            expect(enu?.keySpells).toMatch(/dernier recours|ultime recours|last resort/i);
        });

        it(`[${locale}] Jardin Éternel : croix du Clos [10,20]/[12,20], étape 4 Gardiens présente et ordre initiative`, () => {
            const wing3 = raids["jardin-eternel"].steps.find((s) => s.id === "sanctuaire-step-3")!;
            expect(wing3.bullets.join(" ")).toContain("[10,20]");
            expect(wing3.bullets.join(" ")).toContain("[12,20]");

            const guardians = raids["jardin-eternel"].steps.find((s) => s.id === "sanctuaire-guardians");
            expect(guardians).toBeDefined();
            expect(guardians!.bullets.join(" ")).toMatch(/20.?000/);

            const princess = raids["jardin-eternel"].steps.find((s) => s.id === "sanctuaire-step-7")!;
            expect([...princess.proTips, ...princess.strategy, ...princess.bullets].join(" ")).toMatch(/CaC|melee/i);
        });
    }
});
