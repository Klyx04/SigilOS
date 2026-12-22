import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { compactPublicRushGuide } from "@/lib/rush-public-payload";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Lot 3 — compactPublicRushGuide (allègement HTML Rush Sylvestre)", () => {
    it("retire createdAt/updatedAt, les null/undefined/chaînes vides et le dungeon redondant sans muter l'entrée", () => {
        const input = {
            id: "g1",
            slug: "rush-sylvestre",
            title: "Rush Sylvestre",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
            emptyNote: null,
            blank: "",
            milestones: [
                {
                    id: "m1",
                    title: "Bloc 1",
                    createdAt: "2026-01-01T00:00:00.000Z",
                    description: null,
                    children: [],
                    sequences: [
                        {
                            id: "s1",
                            milestoneId: "m1",
                            order: 1,
                            questName: "Quête 1",
                            note: "",
                            tips: null,
                            createdAt: "2026-01-01T00:00:00.000Z",
                            dungeon: { id: "d1", name: "Donjon 1" },
                            dungeons: [{ id: "d1", name: "Donjon 1", isOptional: false }],
                            activityTags: [
                                {
                                    type: "combat_solo",
                                    name: "solo · Poutch ×1",
                                    monsters: [{ name: "Poutch", slug: "poutch", monsterId: 1 }],
                                },
                            ],
                        },
                    ],
                },
            ],
        };

        const out = compactPublicRushGuide(input);
        // L'entrée n'est pas mutée
        expect(input.createdAt).toBeDefined();
        expect(input.milestones[0].sequences[0].dungeon).toBeDefined();

        // Champs techniques inutiles retirés
        expect("createdAt" in out).toBe(false);
        expect("updatedAt" in out).toBe(false);
        expect("emptyNote" in out).toBe(false);
        expect("blank" in out).toBe(false);
        expect("createdAt" in out.milestones[0]).toBe(false);
        expect("description" in out.milestones[0]).toBe(false);
        // Tableaux vides conservés pour la sûreté des composants (.map/.length)
        expect(out.milestones[0].children).toEqual([]);

        const seq = out.milestones[0].sequences[0];
        expect("createdAt" in seq).toBe(false);
        expect("note" in seq).toBe(false);
        expect("tips" in seq).toBe(false);
        // Redondance dungeon retirée quand dungeons est déjà rempli
        expect("dungeon" in seq).toBe(false);
        expect(seq.dungeons).toHaveLength(1);
        // Les monstres de RushTagBadge restent intacts (liens bestiaire & miniatures)
        expect(seq.activityTags[0].monsters[0].slug).toBe("poutch");
    });

    it("conserve seq.dungeon si seq.dungeons est absent ou vide", () => {
        const input = {
            id: "g1",
            milestones: [
                {
                    id: "m1",
                    sequences: [
                        { id: "s1", dungeon: { id: "d2", name: "Donjon seul" }, dungeons: [] },
                    ],
                },
            ],
        };
        const out = compactPublicRushGuide(input);
        expect(out.milestones[0].sequences[0].dungeon).toEqual({ id: "d2", name: "Donjon seul" });
    });

    it("préserve les booléens false et les nombres 0 (ne retire que null/undefined/chaîne vide)", () => {
        const input = {
            id: "g1",
            isPublicUnderConstruction: false,
            order: 0,
            milestones: [],
        };
        const out = compactPublicRushGuide(input);
        expect(out.isPublicUnderConstruction).toBe(false);
        expect(out.order).toBe(0);
    });
});

describe("Lot 3 — SEO Rush Sylvestre (carte vedette /guides + FAQPage JSON-LD)", () => {
    it("branche compactPublicRushGuide et FAQPage JSON-LD sur /guides/rush-sylvestre", () => {
        const page = read("src/app/guides/rush-sylvestre/page.tsx");
        expect(page).toContain("compactPublicRushGuide");
        expect(page).toContain('"@type": "FAQPage"');
        expect(page).toContain("mainEntity");
    });

    it("met en avant le guide Rush Sylvestre sur /guides quand il n'est pas en construction (fail-closed)", () => {
        const indexPage = read("src/app/guides/page.tsx");
        expect(indexPage).toContain('href="/guides/rush-sylvestre"');
        expect(indexPage).toContain("isPublicUnderConstruction");
    });
});
