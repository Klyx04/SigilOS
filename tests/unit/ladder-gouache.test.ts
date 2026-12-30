import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("Ladder — DA Gouache, transparence et filtres", () => {
    it("la page Ladder porte la portée DA Gouache et l'en-tête peint (sans AuroraBackground)", () => {
        const page = read("src/app/dashboard/[guildId]/ladder/page.tsx");
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-ladder-page");
        expect(page).toContain("gouache");
        expect(page).toContain("da-ladder-header");
        expect(page).not.toContain("AuroraBackground");
    });

    it("da-wakfu.css déclare l'habillage Gouache du Ladder avec les tokens --da-*", () => {
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain(".da-ladder-header");
        expect(css).toContain(".da-ladder-page");
        expect(css).toContain(".da-ladder-card");
    });

    it("getLadderSyncInfo expose la date de début de mesure Discord (measuredSinceAt)", () => {
        const actions = read("src/server/actions/ladder-actions.ts");
        expect(actions).toContain("measuredSinceAt");
        expect(actions).toContain("discordMemberActivity.aggregate");
    });

    it("ladder-client affiche « Mesuré depuis le », filtre par classe et retire les couleurs en dur", () => {
        const client = read("src/app/dashboard/[guildId]/ladder/_components/ladder-client.tsx");
        expect(client).toContain("Mesuré depuis le");
        expect(client).toContain("classFilter");
        expect(client).toContain("Toutes les classes");
        expect(client).not.toContain("fill-indigo-400");
        expect(client).not.toContain("fill-amber-400");
        expect(client).not.toContain("text-pink-400");
        expect(client).not.toContain("font-black");
    });

    it("leaderboard-card adopte la carte Gouache sans slop font-black ni rounded-2xl", () => {
        const card = read("src/app/dashboard/[guildId]/ladder/_components/leaderboard-card.tsx");
        expect(card).toContain("da-ladder-card");
        expect(card).not.toContain("font-black");
        expect(card).not.toContain("rounded-2xl");
    });
});
