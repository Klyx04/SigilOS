import { describe, expect, it } from "vitest";
import {
    buildLocalSuggestions,
    filterLocalSuggestions,
    type LocalSuggestionFlags,
} from "@/components/search/copilot-local-suggestions";

const GUILD_ID = "123456789012345678";

function allVisible(): LocalSuggestionFlags {
    return {
        canViewDashboard: true,
        canViewDocs: true,
        canViewProfile: true,
        canViewMissions: true,
        canViewLadder: true,
        canViewSucces: true,
        canViewDefis: true,
        canViewQuests: true,
        canViewEncyclopedie: true,
        canViewSonges: true,
        canViewStuffGallery: true,
        canViewServices: true,
        canViewMarket: true,
        canViewAvailability: true,
        canViewWorldmap: true,
        canViewMiniGames: true,
        canViewPolls: true,
        canViewRoster: true,
        canViewCalendar: true,
        isMember: true,
        canViewResources: true,
        canViewCommands: true,
        canManageMembers: true,
        canManageRelance: true,
        canValidateMissions: true,
        canViewSettings: true,
        canManageRBAC: true,
        canViewAuditLogs: true,
    };
}

describe("suggestions locales de pages", () => {
    it("respecte les permissions de l'utilisateur", () => {
        const items = buildLocalSuggestions(GUILD_ID, {
            canViewDashboard: true,
            canViewDocs: false,
            canViewRoster: true,
            canManageRBAC: false,
        });

        expect(items.map((item) => item.title)).toContain("Tableau de bord");
        expect(items.map((item) => item.title)).toContain("Annuaire des membres");
        expect(items.map((item) => item.title)).not.toContain("Documentation");
        expect(items.map((item) => item.title)).not.toContain("Rôles & Permissions");
        expect(items.every((item) => item.href.startsWith("/"))).toBe(true);
    });

    it("garde les entrées publiques de plateforme et un lien par guilde", () => {
        const items = buildLocalSuggestions(GUILD_ID, {});
        const titles = items.map((item) => item.title);

        expect(titles).toEqual(["Mises à jour / Changelog", "Tracker de signalements"]);
        expect(items.every((item) => item.href.includes(GUILD_ID))).toBe(true);
    });

    it("filtre localement par titre ou catégorie, sans tenir compte des accents ni de la casse", () => {
        const items = buildLocalSuggestions(GUILD_ID, allVisible());

        const byTitle = filterLocalSuggestions(items, "REGLAGES");
        expect(byTitle.map((item) => item.title)).toEqual(["Réglages"]);

        const byCategory = filterLocalSuggestions(items, "administration");
        expect(byCategory.length).toBeGreaterThanOrEqual(4);
        expect(byCategory.every((item) => item.category === "Administration")).toBe(true);

        expect(filterLocalSuggestions(items, "  ")).toHaveLength(items.length);
        expect(filterLocalSuggestions(items, "introuvable-xyz")).toEqual([]);
    });
});
