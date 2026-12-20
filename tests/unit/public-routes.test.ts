import { describe, it, expect } from "vitest";
import { isPublicRoute } from "@/lib/public-routes";

describe("public-routes — périmètre des pages publiques", () => {
    it("reconnaît la landing et ses pages ouvertes", () => {
        expect(isPublicRoute("/")).toBe(true);
        expect(isPublicRoute("/almanax")).toBe(true);
        expect(isPublicRoute("/boss")).toBe(true);
        expect(isPublicRoute("/boss/quelque-donjon")).toBe(true);
        expect(isPublicRoute("/guilds/ma-guilde")).toBe(true);
        expect(isPublicRoute("/legal/faq")).toBe(true);
        expect(isPublicRoute("/guides/rush-sylvestre")).toBe(true);
    });

    it("la démo publique retirée (20/12/2026) n'est plus une route publique", () => {
        expect(isPublicRoute("/demo")).toBe(false);
        expect(isPublicRoute("/demo/annuaire")).toBe(false);
    });

    it("ne déborde pas sur les espaces connectés", () => {
        expect(isPublicRoute("/dashboard")).toBe(false);
        expect(isPublicRoute("/dashboard/123/calendar")).toBe(false);
        expect(isPublicRoute("/god")).toBe(false);
        expect(isPublicRoute("/overlay/worldmap")).toBe(false);
        expect(isPublicRoute("/guide")).toBe(false); // piège du préfixe « /guides »
        expect(isPublicRoute("/demoniaque")).toBe(false); // ancien piège du préfixe « /demo », retiré
        expect(isPublicRoute(null)).toBe(false);
        expect(isPublicRoute(undefined)).toBe(false);
    });

    it("le changelog interne n'est pas une page publique (plus de /changelog mort)", () => {
        expect(isPublicRoute("/changelog")).toBe(false);
        expect(isPublicRoute("/changelog/v2")).toBe(false);
    });
});
