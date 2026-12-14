import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const SCRIPT = readFileSync("scripts/agent-ro.sh", "utf8");
const CODE = SCRIPT.replace(/^\s*#.*$/gm, "");
const DOC = readFileSync("docs/agents/vps-read-only.md", "utf8");

describe("agent-ro.sh — verbes de mesure bêta (lecture seule)", () => {
    for (const verb of ["dofusdex", "guides", "game", "volumes"]) {
        it(`expose le verbe ${verb} sans argument libre et le documente`, () => {
            expect(SCRIPT).toMatch(new RegExp(`^\\s*${verb}\\)`, "m"));
            expect(SCRIPT).toContain(`deny "${verb} \${ARG}"`);
            expect(DOC).toContain(`\`${verb}\``);
        });
    }

    it("garde les requêtes fixes et le rôle sigil_ro", () => {
        expect(SCRIPT).toContain("psql -U sigil_ro -d sigilos");
        expect(SCRIPT).toContain('FROM \\"DofusItem\\"');
        expect(SCRIPT).toContain('FROM \\"OptimizedGuide\\"');
        expect(SCRIPT).toContain("pg_stat_user_tables");
        expect(CODE).not.toMatch(/\beval\b/);
    });

    it("les volumes de progression restent des estimations sans contenu personnel", () => {
        expect(SCRIPT).toContain("estimated_rows");
        expect(SCRIPT).not.toContain("profileId");
        expect(SCRIPT).not.toContain("characterSlot");
    });
});
