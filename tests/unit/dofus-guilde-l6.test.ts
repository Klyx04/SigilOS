import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    buildEntraideCards,
    countActiveDofusMembers,
    groupDofusMembersByStep,
    UNKNOWN_STEP,
} from "@/lib/dofus-entraide";

const read = (path: string) => readFileSync(path, "utf8");
const codeOf = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const COMPONENT = "src/components/dofus-quests/GuildDofusOverview.tsx";
const ACTIONS = "src/server/actions/dofus-quest-actions.ts";
const CSS = "src/app/da-wakfu.css";

const member = (profileId: string, pseudo: string, extra: Record<string, unknown> = {}) => ({
    profileId,
    pseudo,
    image: null,
    percent: 20,
    isObtained: false,
    currentQuestNames: [] as string[],
    ...extra,
});

describe("Objectif Dofus L6 — entraide guilde", () => {
    it("groupe les membres non obtenus par quête en cours, sans étape = étape non précisée", () => {
        const groups = groupDofusMembersByStep([
            member("a", "Alice", { currentQuestNames: ["Dark Vlad"], percent: 80 }),
            member("b", "Bob", { currentQuestNames: ["Dark Vlad"], percent: 40 }),
            member("c", "Carl", { currentQuestNames: [] }),
            member("d", "Dora", { isObtained: true, currentQuestNames: ["Ignorée"] }),
        ]);
        expect(groups.map((g) => g.step)).toEqual(["Dark Vlad", UNKNOWN_STEP]);
        expect(groups[0].members.map((m) => m.pseudo)).toEqual(["Alice", "Bob"]);
        expect(groups[1].members.map((m) => m.pseudo)).toEqual(["Carl"]);
    });

    it("construit les cartes d'entraide et compte les membres engagés", () => {
        const cards = buildEntraideCards([
            {
                dofusId: "d1",
                slug: "emeraude",
                name: "Dofus Émeraude",
                nameShort: "Émeraude",
                imageUrl: "/module-dofus/Dofus_Emeraude.png",
                totalMembers: 10,
                obtainedCount: 4,
                obtainedPercent: 40,
                membersProgress: [
                    member("a", "Alice", { currentQuestNames: ["Dark Vlad"], percent: 80 }),
                    member("b", "Bob", { currentQuestNames: ["Dark Vlad"], percent: 40 }),
                    member("d", "Dora", { isObtained: true, percent: 100 }),
                    member("e", "Eve", { percent: 0, currentQuestNames: [] }),
                ],
            },
        ]);
        expect(cards[0].inProgressCount).toBe(2);
        expect(cards[0].topStep?.step).toBe("Dark Vlad");
        expect(cards[0].topStep?.members).toHaveLength(2);
        expect(cards[0].obtainedMembers.map((m) => m.pseudo)).toEqual(["Dora"]);
        expect(countActiveDofusMembers(cards)).toBe(3);
        expect(member("f", "Fay", { percent: 0, currentQuestNames: ["Quête active"] }).isObtained).toBe(false);
        expect(groupDofusMembersByStep([member("f", "Fay", { percent: 0, currentQuestNames: ["Quête active"] })])[0].step).toBe("Quête active");
    });

    it("l'UI est en DA Gouache Wakfu et branche DjPostCreateModal pour les sorties", () => {
        const code = codeOf(COMPONENT);
        expect(code).toContain("da-guild-summary");
        expect(code).toContain("da-guild-layout");
        expect(code).toContain("da-guild-card");
        expect(code).toContain("da-guild-modal");
        expect(code).toContain("da-guild-obtained-grid");
        expect(code).toContain("da-plank");
        expect(code).toContain("DjPostCreateModal");
        expect(code).toContain("Créer une sortie");
        expect(code).toContain("Étape de la sortie");
        // Plus de bouton « Proposer une sortie » répété sous chaque étape.
        expect(code).not.toContain("Proposer une sortie");
        expect(code).not.toMatch(/backdrop-blur/);
        expect(code).not.toMatch(/font-black/);
        expect(code).not.toContain("framer-motion");
        expect(code).not.toMatch(/\bRush\b/);
        const css = read(CSS);
        expect(css).toMatch(/\.da-guild-layout\s*\{/);
        expect(css).toMatch(/\.da-guild-modal\s*\{/);
        expect(css).toMatch(/align-items:\s*center/);
        expect(css).toMatch(/@media \(min-width: 1024px\)\s*\{\s*\.da-guild-layout/);
    });

    it("les stats guilde ne comptent plus les Dofus commencés comme obtenus, portent l'avatar et les personnages", () => {
        const actions = codeOf(ACTIONS);
        expect(actions).toContain("if (!p.isObtained) continue;");
        expect(actions).toContain("altPseudos: true");
        expect(actions).toContain("charactersByProfile");
        expect(actions).toContain("characterName: char");
        expect(actions).toContain("image: p.user?.image || null");
        expect(actions).toContain("parseDolmanaxProgress");
        expect(actions).toContain("parseDokilleProgress");
        expect(actions).toContain("parseOcreProgress");
    });
});
