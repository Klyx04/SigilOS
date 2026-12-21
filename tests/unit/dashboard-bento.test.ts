/**
 * Dashboard — refonte Bento et frictions widgets (Lot 2).
 *
 * Vérifie la structure de grille (une seule colonne avant ~56 rem de conteneur,
 * deux colonnes ensuite), la grille adaptative « Aujourd'hui », le raccourci
 * disponibilités et la suppression du composant mort.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const PAGE = "src/app/dashboard/[guildId]/page.tsx";
const TODAY = "src/app/dashboard/[guildId]/_components/sections/today-section.tsx";
const read = (rel: string) => readFileSync(rel, "utf8");

describe("dashboard — grille Bento", () => {
    it("la page définit une grille à partir de la largeur du conteneur, pas de la fenêtre", () => {
        const page = read(PAGE);
        expect(page).toContain("@container");
        expect(page).toContain("@3xl:grid-cols-12");
        expect(page).toContain("@4xl:grid-cols-12");
        expect(page).toContain("@4xl:col-span-8");
        expect(page).toContain("@4xl:col-span-4");
        expect(page).not.toContain("max-w-[1600px]");
    });

    it("les ancres du tour restent portées par les sections", () => {
        const stats = read("src/app/dashboard/[guildId]/_components/sections/stats-section.tsx");
        const agenda = read("src/app/dashboard/[guildId]/_components/sections/agenda-section.tsx");
        const groups = read("src/app/dashboard/[guildId]/_components/sections/groups-section.tsx");
        const activity = read("src/app/dashboard/[guildId]/_components/sections/activity-section.tsx");
        expect(stats).toContain('data-tour="dash-stats"');
        expect(agenda).toContain('data-tour="dash-events"');
        expect(groups).toContain('data-tour="dash-groups"');
        expect(activity).toContain('data-tour="dash-activity"');
    });
});

describe("dashboard — bloc Aujourd'hui", () => {
    it("grille intrinsèque (1, 2 ou 3 éléments sans colonne vide) et état calme", () => {
        const today = read(TODAY);
        expect(today).toContain("flex-wrap");
        expect(today).toContain("basis-56");
        expect(today).not.toContain("sm:grid-cols-3");
        expect(today).toContain("Rien d'urgent aujourd'hui");
        const skeletons = read("src/app/dashboard/[guildId]/_components/sections/skeletons.tsx");
        expect(skeletons).toContain("basis-56");
        expect(skeletons).not.toContain("sm:grid-cols-3");
    });

    it("propose un raccourci disponibilités quand la semaine type n'est pas renseignée", () => {
        const today = read(TODAY);
        expect(today).toContain("showAvailabilityPrompt");
        expect(today).toContain("profile?tab=planning");
        expect(today).toContain("Renseigner mes disponibilités");
        expect(read(PAGE)).toContain("showAvailabilityPrompt={showAvailabilityReminder}");
    });

    it("l'Agenda s'adapte à la largeur de sa colonne (semaine pleine largeur, cartes en container query)", () => {
        const agenda = read("src/app/dashboard/[guildId]/_components/upcoming-events-widget.tsx");
        expect(agenda).toContain("@container");
        expect(agenda).toContain("@lg:grid-cols-2");
        expect(agenda).not.toContain("max-w-2xl");
    });
});

describe("dashboard — composants morts et frictions", () => {
    it("le composant récent stuff mort est supprimé", () => {
        expect(existsSync("src/app/dashboard/[guildId]/_components/recent-stuff-gallery.tsx")).toBe(false);
    });

    it("le flux affiche un compteur seulement s'il y a des acteurs aujourd'hui et regroupe les doublons", () => {
        const feed = read("src/app/dashboard/[guildId]/_components/guild-activity-feed.tsx");
        expect(feed).toContain("×");
        expect(feed).toContain("countActiveActorsToday");
        expect(feed).toContain("uniqueActorsToday > 0");
    });
});
