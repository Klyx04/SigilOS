import { describe, expect, it } from "vitest";
import { filterMembersBySearch, normalizeMemberSearch } from "@/lib/member-search";

const MEMBERS = [
    { id: "1", name: "Azïnux", detail: "Cra" },
    { id: "2", name: "Ardamire", detail: "STAFF" },
    { id: "3", name: "Bomber", detail: "Iop" },
];

describe("recherche de membres par pseudo (sélecteurs d'inscription)", () => {
    it("normalise casse et accents", () => {
        expect(normalizeMemberSearch("  AZÏNUX ")).toBe("azinux");
    });

    it("filtre sans tenir compte des accents ni de la casse", () => {
        expect(filterMembersBySearch(MEMBERS, "azi").map((m) => m.id)).toEqual(["1"]);
        expect(filterMembersBySearch(MEMBERS, "ARDAMIRE").map((m) => m.id)).toEqual(["2"]);
    });

    it("trouve aussi par le détail et retourne toute la liste si la recherche est vide", () => {
        expect(filterMembersBySearch(MEMBERS, "staff").map((m) => m.id)).toEqual(["2"]);
        expect(filterMembersBySearch(MEMBERS, "   ").map((m) => m.id)).toEqual(["1", "2", "3"]);
        expect(filterMembersBySearch(MEMBERS, "introuvable")).toEqual([]);
    });
});
