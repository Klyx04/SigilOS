import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    planRushProgressMove,
    rushContentSequenceIds,
    type RushPlayerProgressRow,
    type RushPublicProgressRow,
} from "@/lib/rush-progress-move";

const ACTIONS = readFileSync("src/server/actions/optimized-guide-actions.ts", "utf8");

function functionOf(source: string, name: string): string {
    const start = source.indexOf(`export async function ${name}(`);
    if (start < 0) return "";
    const next = source.indexOf("\nexport async function ", start + 10);
    return source.slice(start, next > start ? next : source.length);
}

const SRC = "ms-src";
const TARGET = "ms-target";
const NOW = new Date("2026-12-14T12:00:00.000Z");

function playerRow(
    profileId: string,
    characterSlot: string,
    milestoneId: string,
    completedSteps: string[],
    extra: Partial<RushPlayerProgressRow> = {}
): RushPlayerProgressRow {
    return {
        id: `row-${profileId}-${characterSlot}-${milestoneId}`,
        profileId,
        milestoneId,
        characterSlot,
        completedSteps,
        currentStep: null,
        isCompleted: false,
        completedAt: null,
        ...extra,
    };
}

describe("planRushProgressMove — coche et repère suivent la séquence", () => {
    it("déplace la progression des 2 profils × 2 personnages vers le bloc cible", () => {
        const rows: RushPlayerProgressRow[] = [];
        for (const profileId of ["p1", "p2"]) {
            for (const characterSlot of ["PRINCIPAL", "Mule-1"]) {
                rows.push(
                    playerRow(profileId, characterSlot, SRC, ["seq-1"], {
                        currentStep: "seq-1",
                    })
                );
            }
        }

        const plan = planRushProgressMove({
            moves: [{ sequenceId: "seq-1", sourceMilestoneId: SRC }],
            targetMilestoneId: TARGET,
            sourceContentIdsAfter: { [SRC]: ["seq-2"] },
            targetContentIdsAfter: ["seq-3", "seq-1"],
            playerRows: rows,
            publicRows: [],
            now: NOW,
        });

        expect(plan.playerChanges).toHaveLength(8);
        const sourceChanges = plan.playerChanges.filter((c) => c.milestoneId === SRC);
        const targetChanges = plan.playerChanges.filter((c) => c.milestoneId === TARGET);
        expect(sourceChanges).toHaveLength(4);
        expect(targetChanges).toHaveLength(4);
        for (const change of sourceChanges) {
            expect(change.completedSteps).toEqual([]);
            expect(change.currentStep).toBeNull();
            expect(change.isCompleted).toBe(false);
            expect(change.completedAt).toBeNull();
        }
        for (const change of targetChanges) {
            expect(change.action).toBe("create");
            expect(change.completedSteps).toEqual(["seq-1"]);
            expect(change.currentStep).toBe("seq-1");
            expect(change.isCompleted).toBe(false);
        }
    });

    it("recalcule isCompleted/completedAt des deux blocs (source reste complète, cible le devient)", () => {
        const rows: RushPlayerProgressRow[] = [
            // Source : seq-1 + seq-2 cochés, la source reste complète après le départ de seq-1.
            playerRow("p1", "PRINCIPAL", SRC, ["seq-1", "seq-2"], {
                isCompleted: true,
                completedAt: new Date("2026-12-01T10:00:00.000Z"),
            }),
            // Cible : seq-3 déjà coché, seq-1 arrive → la cible devient complète.
            playerRow("p1", "PRINCIPAL", TARGET, ["seq-3"], {
                currentStep: "seq-3",
            }),
        ];

        const plan = planRushProgressMove({
            moves: [{ sequenceId: "seq-1", sourceMilestoneId: SRC }],
            targetMilestoneId: TARGET,
            sourceContentIdsAfter: { [SRC]: ["seq-2"] },
            targetContentIdsAfter: ["seq-3", "seq-1"],
            playerRows: rows,
            publicRows: [],
            now: NOW,
        });

        const source = plan.playerChanges.find((c) => c.milestoneId === SRC)!;
        expect(source.completedSteps).toEqual(["seq-2"]);
        expect(source.isCompleted).toBe(true);
        expect(source.completedAt).toEqual(new Date("2026-12-01T10:00:00.000Z"));

        const target = plan.playerChanges.find((c) => c.milestoneId === TARGET)!;
        expect(target.completedSteps).toEqual(["seq-3", "seq-1"]);
        expect(target.isCompleted).toBe(true);
        expect(target.completedAt).toEqual(NOW);
        // Le repère de la cible reste sur seq-3 (on n'écrase pas un repère non déplacé).
        expect(target.currentStep).toBe("seq-3");
    });

    it("un déplacement sans séquence (no-op) ne produit aucun changement", () => {
        const row = playerRow("p1", "PRINCIPAL", SRC, ["seq-1"]);
        const publicRow: RushPublicProgressRow = {
            id: "pub-1",
            completedMilestones: [SRC],
            completedSteps: { [SRC]: ["seq-1"] },
            bookmarks: { [SRC]: "seq-1" },
            currentStep: "seq-1",
        };
        expect(
            planRushProgressMove({
                moves: [],
                targetMilestoneId: TARGET,
                sourceContentIdsAfter: { [SRC]: ["seq-2"] },
                targetContentIdsAfter: ["seq-1"],
                playerRows: [row],
                publicRows: [publicRow],
            })
        ).toEqual({ playerChanges: [], publicChanges: [] });
    });

    it("déplace aussi la progression des visiteurs (completedSteps, bookmarks, blocs complétés)", () => {
        const publicRows: RushPublicProgressRow[] = [
            {
                id: "pub-1",
                completedMilestones: [SRC],
                completedSteps: { [SRC]: ["seq-1", "seq-2"], [TARGET]: ["seq-3"] },
                bookmarks: { [SRC]: "seq-1" },
                currentStep: "seq-1",
            },
        ];

        const plan = planRushProgressMove({
            moves: [{ sequenceId: "seq-1", sourceMilestoneId: SRC }],
            targetMilestoneId: TARGET,
            sourceContentIdsAfter: { [SRC]: ["seq-2"] },
            targetContentIdsAfter: ["seq-3", "seq-1"],
            playerRows: [],
            publicRows,
            now: NOW,
        });

        expect(plan.publicChanges).toHaveLength(1);
        const change = plan.publicChanges[0];
        expect(change.completedSteps[SRC]).toEqual(["seq-2"]);
        expect(change.completedSteps[TARGET]).toEqual(["seq-3", "seq-1"]);
        expect(change.bookmarks[SRC]).toBeUndefined();
        expect(change.bookmarks[TARGET]).toBe("seq-1");
        expect(change.currentStep).toBe("seq-1");
        expect(change.completedMilestones.sort()).toEqual([SRC, TARGET].sort());
    });

    it("un visiteur sans coche ni repère n'est pas réécrit", () => {
        const plan = planRushProgressMove({
            moves: [{ sequenceId: "seq-1", sourceMilestoneId: SRC }],
            targetMilestoneId: TARGET,
            sourceContentIdsAfter: { [SRC]: ["seq-2"] },
            targetContentIdsAfter: ["seq-1"],
            playerRows: [],
            publicRows: [
                {
                    id: "pub-2",
                    completedMilestones: [],
                    completedSteps: { [SRC]: ["seq-2"] },
                    bookmarks: {},
                    currentStep: null,
                },
            ],
        });
        expect(plan.publicChanges).toEqual([]);
    });
});

describe("actions Rush — la progression est migrée dans la même transaction", () => {
    it("moveRushSequence, bulkMoveRushSequences et reorderRushSequences appellent le plan de progression", () => {
        for (const name of ["moveRushSequence", "bulkMoveRushSequences", "reorderRushSequences"]) {
            const body = functionOf(ACTIONS, name);
            expect(body, name).toContain("applyRushSequenceMove(tx,");
            expect(body, name).toContain("$transaction");
        }
    });

    it("reorderRushSequences garde les mêmes refus que le déplacement (guide, séparateur, info)", () => {
        const body = functionOf(ACTIONS, "reorderRushSequences");
        expect(body).toContain('guide: { slug: "rush-sylvestre" }');
        expect(body).toContain('target.type === "SEPARATEUR"');
        expect(body).toContain('target.type === "INFO"');
        expect(body).toContain("milestoneId: sequence.milestoneId");
    });
});

describe("rushContentSequenceIds", () => {
    it("écarte les encarts info/combat du calcul de complétion", () => {
        expect(
            rushContentSequenceIds([
                { id: "seq-1", activityTags: [] },
                { id: "info-1", activityTags: [{ type: "info_sequence" }] },
                { id: "banner-1", activityTags: [{ type: "sequence_banner", kind: "combat_tactique" }] },
                { id: "seq-2" },
            ])
        ).toEqual(["seq-1", "seq-2"]);
    });
});
