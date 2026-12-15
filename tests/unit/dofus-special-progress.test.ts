import { describe, expect, it } from "vitest";
import {
    parseDokilleProgress,
    parseDolmanaxProgress,
    parseOcreProgress,
} from "@/lib/dofus-special-progress";

describe("Progression Dofus spéciaux (Ocre, Dokille, Dolmanax)", () => {
    it("Dolmanax : pages sur 365, notes prioritaires puis completionPercent", () => {
        expect(parseDolmanaxProgress({ notes: "PAGES:128", completionPercent: 35 })).toEqual({
            percent: 35,
            label: "128/365 pages",
            active: true,
        });
        expect(parseDolmanaxProgress({ notes: null, completionPercent: 50, isObtained: false })).toMatchObject({
            percent: 50,
            label: "183/365 pages",
            active: true,
        });
        expect(parseDolmanaxProgress({ notes: null, isObtained: true })).toEqual({
            percent: 100,
            label: "365/365 pages",
            active: false,
        });
        expect(parseDolmanaxProgress({ notes: null })).toEqual({ percent: 0, label: "0/365 pages", active: false });
    });

    it("Dokille : archimonstres Vulkania uniques sur 20", () => {
        const notes = `KROKILLES:${JSON.stringify(["A", "B", "A", "C"])}`;
        expect(parseDokilleProgress({ notes })).toEqual({
            percent: 15,
            label: "3/20 archis Vulkania",
            active: true,
        });
        expect(parseDokilleProgress({ notes: "KROKILLES:pas-du-json" })).toEqual({
            percent: 0,
            label: "0/20 archis Vulkania",
            active: false,
        });
        expect(parseDokilleProgress({ notes: null, isObtained: true })).toEqual({
            percent: 100,
            label: "20/20 archis Vulkania",
            active: false,
        });
    });

    it("Ocre : pourcentage uniquement si Metamob lié et quête lancée", () => {
        expect(parseOcreProgress({ snapshot: { stats: { progressPercent: 42 } }, metamobPseudo: "Wylan" })).toEqual({
            percent: 42,
            label: "Quête Ocre · 42 % (Metamob)",
            active: true,
        });
        expect(parseOcreProgress({ snapshot: null, metamobPseudo: null })).toEqual({
            percent: 0,
            label: "Metamob non lié",
            active: false,
        });
        expect(parseOcreProgress({ snapshot: { stats: { progressPercent: 0 } }, metamobPseudo: "Wylan" })).toEqual({
            percent: 0,
            label: "Metamob lié · quête Ocre non lancée",
            active: false,
        });
        expect(parseOcreProgress({ isObtained: true })).toEqual({
            percent: 100,
            label: "Quête Ocre terminée",
            active: false,
        });
    });
});
