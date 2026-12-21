/**
 * Mode vitrine du bandeau de stats — une métrique de remplacement utile sans
 * requête supplémentaire (groupes actifs ou prochain rendez-vous).
 */
import { describe, expect, it } from "vitest";
import { buildVitrineMetric } from "@/lib/dashboard-vitrine";
import { readFileSync } from "node:fs";

describe("buildVitrineMetric", () => {
    it("affiche le nombre de groupes actifs en priorité", () => {
        expect(buildVitrineMetric({ activeGroupsCount: 3, nextEventTitle: "Raid du soir" })).toEqual({
            value: "3",
            label: "groupes actifs",
            detail: "Prochain : Raid du soir",
        });
        expect(buildVitrineMetric({ activeGroupsCount: 1 })).toEqual({
            value: "1",
            label: "groupe actif",
            detail: undefined,
        });
    });

    it("retombe sur le prochain rendez-vous puis sur un état calme", () => {
        expect(buildVitrineMetric({ activeGroupsCount: 0, nextEventTitle: "Donjon du jour" })).toEqual({
            value: "Donjon du jour",
            label: "prochain rendez-vous",
        });
        expect(buildVitrineMetric({ activeGroupsCount: 0, nextEventTitle: null })).toEqual({
            value: "Aucun",
            label: "groupe actif",
        });
    });
});

describe("QuickStatsRow — métrique vitrine branchée", () => {
    it("accepte la métrique de remplacement quand la progression Dofus est masquée", () => {
        const source = readFileSync(
            "src/app/dashboard/[guildId]/_components/quick-stats-row.tsx",
            "utf8",
        );
        expect(source).toContain("vitrineMetric");
    });
});
