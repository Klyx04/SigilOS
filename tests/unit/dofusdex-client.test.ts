import { describe, expect, it } from "vitest";
import dex from "../../public/game-data/dofusdex.json";
import { DOFUSDEX_COVERAGE_INDEX } from "@/lib/dofusdex-index";

/**
 * Garde du **DofusDex officiel** (`public/game-data/dofusdex.json`, siphon client Unity).
 * Vérifie que le fichier livré reste cohérent avec ses compteurs et que le contenu 3.8
 * (Dofus de la Source) n'a pas disparu lors d'une mise à jour.
 */
type DexStepLike = {
    type?: string;
    id?: number;
    objectives?: Array<{ type?: string; id?: number }>;
};

describe("DofusDex client — fichier livré", () => {
    it("les compteurs déclarés correspondent au contenu réel", () => {
        let steps = 0;
        let prerequisites = 0;
        let objectives = 0;
        for (const dofus of dex.dofus) {
            const dofusSteps = (dofus.steps ?? []) as DexStepLike[];
            const dofusPrereqs = (dofus.prerequisites ?? []) as DexStepLike[];
            steps += dofusSteps.length;
            prerequisites += dofusPrereqs.length;
            for (const step of dofusSteps) objectives += step.objectives?.length ?? 0;
            for (const prereq of dofusPrereqs) objectives += prereq.objectives?.length ?? 0;
        }
        expect(dex.counts.dofus).toBe(dex.dofus.length);
        expect(dex.counts.steps).toBe(steps);
        expect(dex.counts.prerequisites).toBe(prerequisites);
        expect(dex.counts.objectives).toBe(objectives);
        expect(dex.counts.unresolved).toBe(0);
        expect(dex.unresolved).toEqual([]);
    });

    it("contient le Dofus de la Source (3.8) et ses 9 quêtes", () => {
        const source = dex.dofus.find((dofus) => dofus.id === 37);
        expect(source?.name).toBe("Dofus de la Source");
        const sourceSteps = (source?.steps ?? []) as DexStepLike[];
        const achievement = sourceSteps.find((step) => step.type === "achievement");
        expect(achievement?.id).toBe(9104);
        const questIds = (achievement?.objectives ?? [])
            .filter((objective) => objective.type === "quest")
            .map((objective) => objective.id)
            .sort((a, b) => (a ?? 0) - (b ?? 0));
        expect(questIds).toEqual([2551, 2552, 2568, 2569, 2570, 2571, 2572, 2573, 2574]);
    });

    it("l'index de couverture expose la Source hors référentiel Rush (31 entrées)", () => {
        expect(DOFUSDEX_COVERAGE_INDEX.entries).toHaveLength(31);
        const source = DOFUSDEX_COVERAGE_INDEX.entries.find((entry) => entry.dexId === 37);
        expect(source).toMatchObject({ metaId: null, name: "Dofus de la Source" });
        expect(source?.coreQuestIds).toHaveLength(9);
    });
});
