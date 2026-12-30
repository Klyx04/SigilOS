/**
 * Lot 4b — Dracorune par objet dans un lot multiple : éditeur, payload,
 * édition, garde serveur, embed Discord par objet et affichage dans le lot.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bundleItemsSchema } from "@/lib/market/bundle";

const read = (path: string) => readFileSync(path, "utf8");

describe("Marché — Dracorune par objet (lot multiple)", () => {
    it("le schéma d'un objet de lot accepte une Dracorune et sa cible", () => {
        const parsed = bundleItemsSchema.safeParse([
            {
                name: "Bouclier Akwadala",
                quantity: 1,
                priceKamas: 500_000,
                dracoruneType: "IVOIRE",
                dracoruneTo: "Feu",
            },
            { name: "Arc de Chasse", quantity: 1, priceKamas: 300_000 },
        ]);
        expect(parsed.success).toBe(true);
        if (parsed.success) {
            expect(parsed.data[0].dracoruneType).toBe("IVOIRE");
            expect(parsed.data[0].dracoruneTo).toBe("Feu");
            expect(parsed.data[1].dracoruneType).toBeUndefined();
        }
        const bad = bundleItemsSchema.safeParse([
            { name: "A", quantity: 1, priceKamas: 1, dracoruneType: "DRAGON" },
            { name: "B", quantity: 1, priceKamas: 1 },
        ]);
        expect(bad.success).toBe(false);
    });

    it("l'éditeur de lot propose le sélecteur Dracorune par équipement (6 runes + cible Ivoire)", () => {
        const editor = read("src/app/dashboard/[guildId]/marche/_components/market-bundle-items-editor.tsx");
        expect(editor).toContain("DRACORUNE_TYPES.map");
        expect(editor).toContain("DRACORUNE_RESISTANCE_ELEMENTS.map");
        expect(editor).toContain("dracoruneType: selected ? null : type");
        expect(editor).toContain('dracoruneTo: element');
        // Changer d'objet efface la Dracorune de la ligne.
        expect(editor).toContain("dracoruneType: null");
        expect(editor).toContain("dracoruneTo: null");
    });

    it("l'assistant transporte la Dracorune par objet (état, payload, édition)", () => {
        const client = read("src/app/dashboard/[guildId]/marche/_components/market-create-client.tsx");
        expect(client).toContain("dracoruneType?: DracoruneType | null");
        expect(client).toContain("isDracoruneType(entry.dracoruneType)");
        expect(client).toContain("dracoruneTo: entry.dracoruneTo ?? null");
        const modifier = read("src/app/dashboard/[guildId]/marche/[listingId]/modifier/page.tsx");
        expect(modifier).toContain("component.dracoruneType");
        expect(modifier).toContain("dracoruneTo: component.dracoruneTo ?? null");
        expect(modifier).toContain("isDracoruneType(component.dracoruneType)");
    });

    it("la garde serveur valide la Dracorune de chaque objet du lot", () => {
        const bundle = read("src/server/market/bundle.ts");
        expect(bundle).toContain("validateDracoruneDeclaration({");
        expect(bundle).toContain("declaresDracorune");
        expect(bundle).toContain("itemSetName: catalog.itemSetName ?? null");
        expect(bundle).toContain("isEquipmentListing: policy.statEditorAllowed");
    });

    it("l'embed Discord par objet et la fiche du lot affichent la Dracorune de l'objet", () => {
        const discord = read("src/server/market/discord.ts");
        expect(discord).toContain("dracoruneType: component.dracoruneType");
        expect(discord).toContain("dracoruneLabel: component.dracoruneLabel");
        expect(discord).toContain("dracoruneTo: component.dracoruneTo");
        expect(discord).toMatch(/select:\s*\{[\s\S]*dracoruneType: true[\s\S]*dracoruneLabel: true/);
        const listing = read("src/app/dashboard/[guildId]/marche/_components/market-listing-client.tsx");
        expect(listing).toContain("component.dracoruneLabel ?? \"Draconisé\"");
    });
});
