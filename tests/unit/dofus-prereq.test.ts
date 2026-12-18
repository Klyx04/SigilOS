import { describe, expect, it } from "vitest";
import {
    cascadeBlockedDependents,
    evaluateQuestPrereqs,
    findNextActionableQuest,
    readStoredQuestPrereqs,
    resolveStoredPrereqs,
    type DofusPrereqRule,
} from "@/lib/dofus-prereq";

const ref = (questId: number, entryId: string | null, name = `Quête ${questId}`) => ({
    questId,
    name,
    entryId,
});

describe("prérequis entre quêtes DofusDex — règle pure", () => {
    it("bloque tant que les prérequis ET ne sont pas validés", () => {
        const rule: DofusPrereqRule = {
            and: [ref(1, "a"), ref(2, null)],
            or: [],
        };
        const before = evaluateQuestPrereqs(rule, new Set(), "q");
        expect(before.blocked).toBe(true);
        expect(before.missingAnd.map((r) => r.entryId)).toEqual(["a"]);
        expect(before.missingCount).toBe(1);

        const after = evaluateQuestPrereqs(rule, new Set(["a"]), "q");
        expect(after.blocked).toBe(false);
        expect(after.missingAnd).toEqual([]);
    });

    it("un prérequis inconnu (hors DofusDex) ne verrouille jamais à vie", () => {
        const rule: DofusPrereqRule = {
            and: [ref(1, null)],
            or: [[ref(2, null), ref(3, null)]],
        };
        const evaluation = evaluateQuestPrereqs(rule, new Set(), "q");
        expect(evaluation.blocked).toBe(false);
        expect(evaluation.missingCount).toBe(0);
    });

    it("un groupe OU est satisfait dès qu'une alternative connue est validée", () => {
        const rule: DofusPrereqRule = {
            and: [],
            or: [[ref(10, "b"), ref(11, "c")]],
        };
        expect(evaluateQuestPrereqs(rule, new Set(), "q").blocked).toBe(true);
        const satisfied = evaluateQuestPrereqs(rule, new Set(["c"]), "q");
        expect(satisfied.blocked).toBe(false);
        expect(satisfied.missingOr).toEqual([]);
    });

    it("une quête ne se verrouille jamais elle-même", () => {
        const rule: DofusPrereqRule = { and: [ref(7, "q")], or: [] };
        expect(evaluateQuestPrereqs(rule, new Set(), "q").blocked).toBe(false);
    });

    it("lit et résout les prérequis stockés dans requirements.questPrereqs", () => {
        const stored = readStoredQuestPrereqs({
            isDungeonQuest: true,
            questPrereqs: {
                and: [{ id: 232, name: "L'île des naufragés" }, { id: 232, name: "Doublon" }, { id: 0, name: "Invalide" }],
                or: [[{ id: 439, name: "L'éternelle moisson" }], []],
            },
        });
        expect(stored).toEqual({
            and: [{ id: 232, name: "L'île des naufragés" }],
            or: [[{ id: 439, name: "L'éternelle moisson" }]],
        });
        const resolved = resolveStoredPrereqs(stored, (questId) => (questId === 232 ? "entry-232" : null));
        expect(resolved.and[0].entryId).toBe("entry-232");
        expect(resolved.or[0][0].entryId).toBeNull();
        expect(readStoredQuestPrereqs({ hideObjectives: true })).toBeNull();
    });

    it("une quête complétée dans une autre copie du Dofus satisfait le prérequis", () => {
        const rule: DofusPrereqRule = { and: [ref(42, "copy-a")], or: [] };
        expect(evaluateQuestPrereqs(rule, new Set(), "self").blocked).toBe(true);
        expect(evaluateQuestPrereqs(rule, new Set(), "self", new Set([42])).blocked).toBe(false);
    });

    it("dévalide en cascade les quêtes qui deviennent bloquées (même désordonnées)", () => {
        const entries = [
            // D placée avant B/C : la boucle jusqu'à point fixe doit la rattraper.
            { entryId: "d", prereqs: { and: [], or: [[ref(2, "b"), ref(3, "c")]] } },
            { entryId: "b", prereqs: { and: [ref(1, "a")], or: [] } },
            { entryId: "c", prereqs: { and: [ref(1, "a")], or: [] } },
            { entryId: "e", prereqs: { and: [], or: [[ref(2, "b"), ref(4, null)]] } },
        ];
        const completed = new Set(["a", "b", "c", "d", "e"]);
        const removed = cascadeBlockedDependents(entries, completed, "a");
        expect([...removed].sort()).toEqual(["b", "c", "d"]);
        // E reste valide : son groupe OU contient une alternative inconnue (non
        // vérifiable) → jamais bloquant, même si b est retirée.
        expect(removed).not.toContain("e");
    });

    it("dévalide aussi les repères IN_PROGRESS devenus bloqués", () => {
        const entries = [
            { entryId: "a", prereqs: null },
            { entryId: "b", prereqs: { and: [ref(1, "a")], or: [] } },
            { entryId: "c", prereqs: { and: [ref(1, "a")], or: [] } },
        ];
        const completed = new Set(["a", "b"]);
        const inProgress = new Set(["c"]);
        const removed = cascadeBlockedDependents(entries, completed, "a", inProgress);
        expect([...removed].sort()).toEqual(["b", "c"]);
    });

    it("respecte une autre copie complétée du même id client dans la cascade", () => {
        const entries = [
            { entryId: "b", prereqs: { and: [ref(1, "a1")], or: [] } },
            { entryId: "c", prereqs: { and: [ref(1, "a1")], or: [] } },
        ];
        const questIds = new Map([
            ["a1", 1],
            ["a2", 1],
            ["b", 2],
            ["c", 3],
        ]);
        const completedWithCopy = new Set(["a1", "a2", "b"]);
        const inProgress = new Set(["c"]);
        expect(
            cascadeBlockedDependents(entries, completedWithCopy, "a1", inProgress, questIds),
        ).toEqual([]);
        const completedSingleCopy = new Set(["a1", "b"]);
        expect(
            [...cascadeBlockedDependents(entries, completedSingleCopy, "a1", inProgress, questIds)].sort(),
        ).toEqual(["b", "c"]);
    });

    it("trouve la première quête actionnable non validée et non bloquée", () => {
        const quests = [{ id: "a" }, { id: "b" }, { id: "c" }];
        const rules: Record<string, DofusPrereqRule | null> = {
            b: { and: [ref(1, "a")], or: [] },
            c: { and: [], or: [] },
        };
        expect(findNextActionableQuest(quests, new Set(), rules)?.id).toBe("a");
        expect(findNextActionableQuest(quests, new Set(["a"]), rules)?.id).toBe("b");
        expect(findNextActionableQuest(quests, new Set(["a", "b"]), rules)?.id).toBe("c");
        expect(findNextActionableQuest(quests, new Set(["a", "b", "c"]), rules)).toBeNull();
    });
});
