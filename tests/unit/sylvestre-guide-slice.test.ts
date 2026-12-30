import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import {
    SYLVESTRE_CHAPTERS,
    SYLVESTRE_CHAPTER_ONE_STEPS,
    SYLVESTRE_CHECKLIST,
    SYLVESTRE_COUNTS,
    computeSylvestreProgress,
} from "@/lib/sylvestre-guide";

const ROOT = path.resolve(__dirname, "../..");

describe("Guide Sylvestre — données de la tranche verticale", () => {
    it("expose les 6 chapitres de la trame avec des visuels locaux existants", () => {
        expect(SYLVESTRE_CHAPTERS).toHaveLength(6);
        expect(SYLVESTRE_CHAPTERS[0]).toMatchObject({
            id: "depart",
            number: 1,
            title: "Départ et bases",
        });
        expect(SYLVESTRE_CHAPTERS.map((chapter) => chapter.id)).toEqual([
            "depart",
            "primordiaux-1",
            "primordiaux-2",
            "prerequis",
            "eliocalypse",
            "sylvestre",
        ]);
        for (const chapter of SYLVESTRE_CHAPTERS) {
            expect(chapter.title.length, chapter.id).toBeGreaterThan(3);
            expect(chapter.summary.length, chapter.id).toBeGreaterThan(20);
            expect(["emeraude", "cauchemar", "ocre"]).toContain(chapter.theme);
            for (const icon of chapter.icons) {
                expect(icon.alt.length, icon.src).toBeGreaterThan(3);
                expect(existsSync(path.join(ROOT, "public", icon.src)), icon.src).toBe(true);
            }
        }
    });

    it("détaille les 6 blocs du chapitre I (Départ et bases)", () => {
        expect(SYLVESTRE_CHAPTER_ONE_STEPS).toHaveLength(6);
        expect(SYLVESTRE_CHAPTER_ONE_STEPS.map((step) => step.key)).toEqual([
            "intro",
            "incarnam",
            "astrub",
            "prereq_prim",
            "prereq_ivoire_ebene",
            "align1",
        ]);
        for (const step of SYLVESTRE_CHAPTER_ONE_STEPS) {
            expect(step.title.length, step.key).toBeGreaterThan(3);
            expect(step.summary.length, step.key).toBeGreaterThan(30);
            expect(step.points.length, step.key).toBeGreaterThanOrEqual(3);
            expect(step.prepare.length, step.key).toBeGreaterThanOrEqual(2);
            expect(step.trap.length, step.key).toBeGreaterThan(20);
            expect(step.rushHref).toBe("/guides/rush-sylvestre");
        }
    });

    it("fournit une checklist avant départ de 12 points groupés et sans doublon", () => {
        expect(SYLVESTRE_CHECKLIST).toHaveLength(12);
        expect(new Set(SYLVESTRE_CHECKLIST.map((item) => item.id)).size).toBe(12);
        expect(new Set(SYLVESTRE_CHECKLIST.map((item) => item.group)).size).toBeGreaterThanOrEqual(3);
        for (const item of SYLVESTRE_CHECKLIST) {
            expect(item.label.length, item.id).toBeGreaterThan(15);
        }
    });

    it("affiche les compteurs mesurés de la trame (6 chapitres, 29 étapes, 522 séquences)", () => {
        expect(SYLVESTRE_COUNTS).toEqual({ chapters: 6, steps: 29, sequences: 522 });
    });

    it("calcule une progression locale fiable sans compter les doublons ni les inconnues", () => {
        expect(computeSylvestreProgress([], 29)).toEqual({ done: 0, total: 29, percent: 0 });
        expect(computeSylvestreProgress(["intro", "astrub", "intro", "inconnu"], 29)).toEqual({
            done: 2,
            total: 29,
            percent: 7,
        });
        expect(computeSylvestreProgress(SYLVESTRE_CHAPTER_ONE_STEPS.map((step) => step.id), 29)).toEqual({
            done: 6,
            total: 29,
            percent: 21,
        });
    });
});
