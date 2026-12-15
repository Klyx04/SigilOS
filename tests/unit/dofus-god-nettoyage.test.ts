import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const PAGE = "src/app/god/quetes-dofus/page.tsx";
const TAGS = "src/components/admin/DofusTagManager.tsx";

describe("God Quêtes Dofus — nettoyage (client = source du contenu)", () => {
    it("la page God ne monte plus le Quest Builder legacy et garde DofusDex ISO + réglages éditoriaux", () => {
        const page = read(PAGE);
        expect(page).not.toContain("DofusQuestGodManager");
        expect(page).not.toContain("Quest Builder");
        expect(page).not.toContain("value=\"builder\"");
        expect(existsSync("src/components/admin/DofusQuestGodManager.tsx")).toBe(false);
        expect(page).toContain("DofusDexManager");
        expect(page).toContain('value="dofusdex"');
        expect(page).toContain("DofusDex ISO");
        expect(page).toContain("DofusTagManager");
        expect(page).toContain("Réglages éditoriaux");
    });

    it("les tags éditoriaux ne créent/suppriment plus de Dofus et n'importent pas d'image", () => {
        const tags = read(TAGS);
        expect(tags).toContain("getDofusItemsForTagging");
        expect(tags).toContain("updateDofusTags");
        expect(tags).not.toContain("upsertDofusItem");
        expect(tags).not.toContain("deleteDofusItem");
        expect(tags).not.toContain("Coquille Vide");
        expect(tags).not.toMatch(/uploadImageFile|type="file"/);
        expect(tags).toContain("Réglages éditoriaux (non ISO client)");
        expect(tags).toContain("public/module-dofus/");
        expect(tags).not.toMatch(/backdrop-blur/);
    });

    it("le gestionnaire DofusDex reste la porte d'entrée du contenu (dry-run/apply + mapping donjons)", () => {
        const manager = read("src/components/admin/DofusDexManager.tsx");
        expect(manager).toContain("previewDofusDexImport");
        expect(manager).toContain("applyDofusDexImport");
        expect(manager).toContain("Synchroniser (dry-run)");
        expect(manager).toContain("assignDungeonDofusDbId");
    });
});
