import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

describe("dofusdex — God (onglet DofusDex ISO)", () => {
    it("la page God expose l'onglet et le composant DofusDexManager", () => {
        const page = read("src/app/god/quetes-dofus/page.tsx");
        expect(page).toContain("DofusDexManager");
        expect(page).toContain('value="dofusdex"');
        expect(page).toContain("DofusDex ISO");
        expect(page).toContain('canAccessBrick("game-data-quetes")');
    });

    it("le manager propose dry-run, apply, arbre par Dofus et résolution des donjons", () => {
        const component = read("src/components/admin/DofusDexManager.tsx");
        expect(component).toContain("previewDofusDexImport");
        expect(component).toContain("applyDofusDexImport");
        expect(component).toContain("Synchroniser (dry-run)");
        expect(component).toContain("Appliquer");
        expect(component).toContain("assignDungeonDofusDbId");
        expect(component).toContain("listDungeonsForDofusDex");
        expect(component).toContain("Donjons / objectifs non résolus");
        expect(component).not.toContain("api.dofusdb.fr");
        expect(component).not.toContain("fetch(");
    });

    it("le service crée les DofusItem déclarés manquants (ex. Dofus de la Source) avant l'import", () => {
        const service = read("src/server/dofusdex-sync-service.ts");
        expect(service).toContain("normalizeDofusItems");
        expect(service).toContain("missingItems");
        expect(service).toContain("client.dofusItem.create");
        expect(service).not.toContain("api.dofusdb.fr");
        expect(service).not.toContain("fetch(");
    });

    it("les actions DofusDex sont authentifiées, bornées, limitées et auditées", () => {
        const actions = read("src/server/actions/dofusdex-actions.ts");
        expect(actions).toContain("requireGodAccess");
        expect(actions).toContain('isSuperAdmin()');
        expect(actions).toContain('canAccessBrick("game-data-quetes")');
        expect(actions).toContain("previewDofusDexImport");
        expect(actions).toContain("applyDofusDexImport");
        expect(actions).toContain("assignDungeonDofusDbId");
        expect(actions).toContain("rateLimit(");
        expect(actions).toContain("createGodAuditLog");
        expect(actions).toContain("GOD_DOFUSDEX_SYNC");
        expect(actions).not.toContain("api.dofusdb.fr");
        expect(actions).not.toContain("fetch(");
    });

    it("la grille reste responsive : pas de largeur fixe ni de troncature sans min-w-0", () => {
        const component = read("src/components/admin/DofusDexManager.tsx");
        expect(component).not.toMatch(/\bw-\[\d+px\]/);
        expect(component).not.toContain("w-screen");
        expect(component).toContain("min-w-0");
        expect(component).toContain("flex-wrap");
        expect(component).toContain("min-h-11");
    });
});
