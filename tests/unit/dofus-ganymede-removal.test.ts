import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("Ganymède — retrait du rendu user/god et de la modale membre", () => {
    it("les surfaces Ganymède user/god et leur parser sont supprimés", () => {
        for (const file of [
            "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/OptimizedGuideClient.tsx",
            "src/components/dofus-quests/DofusQuestBanner.tsx",
            "src/lib/ganymede-parser.ts",
            "src/app/god/dofus-guides/page.tsx",
            "src/app/god/dofus-guides/OptimizedGuideAdminClient.tsx",
            "public/assets/icons/ganymede.webp",
        ]) {
            expect(existsSync(file), file).toBe(false);
        }
        const actions = read("src/server/actions/optimized-guide-actions.ts");
        expect(actions).not.toContain("importGanymedeGuide");
        expect(actions).not.toContain("listSubGuides");
        expect(actions).not.toContain("getSubGuideSteps");
        expect(actions).not.toContain("@/lib/ganymede-parser");
        expect(actions).not.toContain("getMemberAllGuidesProgress");
    });

    it("la page guide membre ne sert plus que la timeline Rush", () => {
        const page = read("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/page.tsx");
        expect(page).not.toContain("OptimizedGuideClient");
        expect(page).not.toContain("listSubGuides");
        expect(page).toContain('guide.displayMode !== "TIMELINE"');
        expect(page).toContain("RushTimelineClient");
    });

    it("le God n'expose plus Guides Optim. ni les hosts Ganymède", () => {
        const nav = read("src/components/layout/god-nav-config.ts");
        expect(nav).not.toContain("dofus-guides");
        expect(nav).not.toContain("game-data-guides");
        const godPage = read("src/app/god/page.tsx");
        expect(godPage).not.toContain("game-data-guides");
        expect(read("src/lib/csp.ts")).not.toContain("ganymede-app.com");
        expect(read("src/app/api/proxy-image/route.ts")).not.toContain("ganymede-app.com");
        expect(read("next.config.ts")).not.toContain("ganymede-app.com");
        expect(read("src/app/legal/mentions/page.tsx")).not.toContain("ganymede-app.com");
    });

    it("la modale du membre affiche l'avancement Rush Sylvestre (plus les guides/progression complète)", () => {
        const hub = read("src/components/dofus-quests/DofusQuestHub.tsx");
        expect(hub).not.toContain("getMemberAllGuidesProgress");
        expect(hub).not.toContain("Guides suivis");
        expect(hub).toContain("getMemberRushProgress");
        expect(hub).toContain("Rush Sylvestre");
        expect(hub).toContain("activeBlock");
        const action = read("src/server/actions/rush-member-actions.ts");
        expect(action).toContain('where: { slug: "rush-sylvestre" }');
        expect(action).toContain("guildId: internalGuildId");
        expect(action).toContain("status: \"ACTIVE\"");
        expect(action).toContain("characterSlot = characterName");
        expect(action).not.toContain("getMemberAllGuidesProgress");
    });
});

describe("Ganymède — L7 : suppression complète (schéma, migration, code, données)", () => {
    it("le schéma ne porte plus les modèles/tables Ganymède", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).not.toMatch(/\bmodel\s+SubGuideData\b/);
        expect(schema).not.toMatch(/\bmodel\s+OptimizedGuideStep\b/);
        expect(schema).not.toMatch(/\bsteps\s+OptimizedGuideStep\[\]/);
        expect(schema).not.toContain("ganymadeId");
    });

    it("la migration supprime les deux tables et les guides legacy", () => {
        const file = "prisma/migrations/20270209000000_drop_ganymede_tables/migration.sql";
        expect(existsSync(file), file).toBe(true);
        const sql = read(file);
        expect(sql).toContain('DROP TABLE IF EXISTS "OptimizedGuideStep"');
        expect(sql).toContain('DROP TABLE IF EXISTS "SubGuideData"');
        expect(sql).toContain("\"slug\" = 'progression-complete'");
        expect(sql).toContain("\"slug\" LIKE 'rush-sylvestre-archive-%'");
        // SQL inverse documenté (obligatoire pour une migration destructive)
        expect(sql.toLowerCase()).toContain("sql inverse");
    });

    it("aucun code serveur, script ou outil ops ne référence les tables Ganymède", () => {
        const actions = read("src/server/actions/optimized-guide-actions.ts");
        expect(actions).not.toContain("db.subGuideData");
        expect(actions).not.toContain("db.optimizedGuideStep");
        expect(actions).not.toContain("upsertOptimizedGuide");
        expect(existsSync("scripts/siphon-guide-images.ts")).toBe(false);
        const agentRo = read("scripts/agent-ro.sh");
        expect(agentRo).not.toContain("SubGuideData");
        expect(agentRo).not.toContain("OptimizedGuideStep");
        const pkg = JSON.parse(read("package.json"));
        expect(pkg.scripts?.["build:siphon"]).toBeUndefined();
        // Le bundle supprimé ne doit plus être construit par l'image Docker.
        expect(read("Dockerfile")).not.toContain("build:siphon");
        expect(read(".gitignore")).not.toContain("siphon-guide-images.js");
    });

    it("l'ancien style ganymade-step-text a disparu du composant et de la CSS", () => {
        const component = read(
            "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/components.tsx"
        );
        const css = read(
            "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/guide-styles.css"
        );
        expect(component).not.toContain("ganymade-step-text");
        expect(css).not.toContain("ganymade-step-text");
        expect(component).toContain("guide-step-text");
    });
});
