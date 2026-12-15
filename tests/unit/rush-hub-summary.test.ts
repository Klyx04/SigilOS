import { describe, expect, it } from "vitest";
import { buildRushHubSummary } from "@/lib/rush-hub-summary";

const seq = (id: string, extra: Record<string, unknown> = {}) => ({ id, ...extra });

describe("Rush hub — résumé du bandeau (L2)", () => {
    it("compte les séquences de contenu, ignore bandeaux et blocs non cochables", () => {
        const summary = buildRushHubSummary([
            { id: "sep", title: "Séparateur", type: "SEPARATEUR", order: 0, sequences: [seq("s-sep")] },
            {
                id: "b1",
                title: "Bloc 1",
                type: "DOFUS",
                order: 1,
                sequences: [
                    seq("q1"),
                    seq("info", { activityTags: [{ type: "info_sequence" }] }),
                    seq("q2"),
                    seq("q2-bis", { activityTags: [{ type: "choice_group", name: "grp" }] }),
                    seq("q2-ter", { activityTags: [{ type: "choice_group", name: "grp" }] }),
                ],
                playerProgress: [{ completedStepIds: ["q1", "q2-bis"] }],
            },
        ]);
        // q1 + q2-bis (groupe grp satisfait une seule fois) = 2 étapes sur 3 (q1, grp, q…)
        expect(summary.totalSteps).toBe(3);
        expect(summary.completedSteps).toBe(2);
        expect(summary.percent).toBe(67);
        expect(summary.activeBlock).toMatchObject({ id: "b1", chapter: 1, title: "Bloc 1" });
        expect(summary.started).toBe(true);
    });

    it("choisit le dernier bloc validé comme bloc actif quand aucun repère n'est posé", () => {
        const summary = buildRushHubSummary([
            {
                id: "b1",
                title: "Premier",
                type: "DOFUS",
                order: 1,
                sequences: [seq("q1")],
                playerProgress: [{ completedStepIds: ["q1"] }],
            },
            {
                id: "b2",
                title: "Deuxième",
                type: "DOFUS",
                order: 2,
                sequences: [seq("q2"), seq("q3")],
                playerProgress: [{ completedStepIds: ["q2"] }],
            },
        ]);
        expect(summary.activeBlock).toMatchObject({ id: "b2", chapter: 2, done: 1, total: 2 });
        expect(summary.completedSteps).toBe(2);
        expect(summary.totalSteps).toBe(3);
    });

    it("le repère « je suis ici » (bookmarkedSeqId) gagne sur la dernière coche", () => {
        const summary = buildRushHubSummary([
            {
                id: "b1",
                title: "Premier",
                type: "DOFUS",
                order: 1,
                sequences: [seq("q1")],
                playerProgress: [{ completedStepIds: ["q1"] }],
            },
            {
                id: "b2",
                title: "Deuxième",
                type: "DOFUS",
                order: 2,
                sequences: [seq("q2")],
                playerProgress: [{ completedStepIds: [], bookmarkedSeqId: "q2" }],
            },
        ]);
        expect(summary.activeBlock).toMatchObject({ id: "b2", title: "Deuxième" });
        expect(summary.started).toBe(true);
    });

    it("sans aucune progression : premier bloc proposé, démarré = faux, 0 %", () => {
        const summary = buildRushHubSummary([
            { id: "b0", title: "Info", type: "INFO", order: 0, sequences: [seq("i0")] },
            { id: "b1", title: "Départ", type: "DOFUS", order: 1, sequences: [seq("q1"), seq("q2")] },
        ]);
        expect(summary.activeBlock).toMatchObject({ id: "b1", chapter: 1, done: 0, total: 2 });
        expect(summary.started).toBe(false);
        expect(summary.percent).toBe(0);
        expect(summary.totalSteps).toBe(2);
    });

    it("un bloc marqué isCompleted compte toutes ses séquences de contenu", () => {
        const summary = buildRushHubSummary([
            {
                id: "b1",
                title: "Fini",
                type: "DOFUS",
                order: 1,
                sequences: [seq("q1"), seq("q2")],
                playerProgress: [{ isCompleted: true, completedSteps: [] }],
            },
        ]);
        expect(summary.completedSteps).toBe(2);
        expect(summary.percent).toBe(100);
    });
});
