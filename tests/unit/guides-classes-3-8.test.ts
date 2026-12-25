import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { RAIDS_DATA, RAIDS_DATA_EN } from "@/lib/raid-overlay-data";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

/**
 * Garde de véracité 3.8 — guides raid (Gigalodon / Sanctuaire) et overlay.
 *
 * Sources :
 * - 3.8 (ajout du 2 déc. 2026) : le bonus de dégâts des portails Eliotrope est
 *   réservé aux Eliotropes ; les alliés peuvent toujours lancer leurs sorts à
 *   travers les portails, sans bonus.
 * - DofusNoobs (maj 29/06/2026) : le Gigalodon ne peut pas être déplacé ;
 *   Willorque est Enraciné mais portable par un Pandawa.
 */
describe("Guides raid — mécaniques de classes (3.8)", () => {
    it("Gigalodon FR : Eliotrope sans bonus allié, Gigalodon indéplaçable, pas de mur de bombes Roublard, Sacrieur présent", () => {
        const src = read("src/content/guides/guide-gigalodon-dofus.ts");
        expect(src).not.toMatch(/Multiplie les dégâts de tous les alliés/i);
        expect(src).not.toMatch(/Portails Eliotrope \+ Vulnérabilité/i);
        expect(src).not.toMatch(/Roublard|bomb/i);
        expect(src).not.toMatch(/place[rz]? le Gigalodon/i);
        expect(src).not.toMatch(/positionne le Gigalodon/i);
        expect(src).not.toMatch(/et les portails pour délivrer/i);
        expect(src).not.toMatch(/explosions à travers les portails/i);
        expect(src).toContain("bonus de dégâts des portails est réservé à l'Éliotrope");
        expect(src).toContain("Gigalodon ne peut pas être déplacé");
        expect(src).toContain('alt="Sacrieur"');
        // Le Panda Cheese de Willorque reste valide (Enraciné mais portable).
        expect(src).toContain("portable par un Pandawa");
    });

    it("Gigalodon EN : miroir aligné (Eliotrope, Gigalodon indéplaçable, Brewing, Sacrier)", () => {
        const src = read("src/content/guides/en/guide-gigalodon-dofus.ts");
        expect(src).not.toMatch(/Massively amplifies all allied/i);
        expect(src).not.toMatch(/Eliotrope Portals \+ Vulnerability/i);
        expect(src).not.toMatch(/Rogue\b|bomb/i);
        expect(src).not.toMatch(/Fermentation/);
        expect(src).not.toMatch(/secures Gigalodon/i);
        expect(src).not.toMatch(/place[rz]? (the )?Gigalodon/i);
        expect(src).not.toMatch(/Eliotrope portals for extreme damage/i);
        expect(src).toContain("the portal damage bonus is exclusive to Eliotrope");
        expect(src).toContain("Gigalodon cannot be moved");
        expect(src).toContain("Brewing, Vulnerability");
        expect(src).toContain('alt="Sacrier"');
        expect(src).toContain("can be carried by Pandawa");
    });

    it("Sanctuaire FR/EN : précise que les alliés passent les portails sans bonus de dégâts depuis la 3.8", () => {
        const fr = read("src/content/guides/guide-sanctuaire-jardins-eternels.ts");
        const en = read("src/content/guides/en/guide-sanctuaire-jardins-eternels.ts");
        expect(fr).toMatch(/3\.8/);
        expect(fr).toContain("sans bonus de dégâts");
        expect(fr).toContain("réservé à l'Éliotrope");
        expect(fr).not.toMatch(/Multiplie les dégâts|amplifie les dégâts/i);
        expect(en).toMatch(/3\.8/);
        expect(en).toContain("without the damage bonus");
        expect(en).toContain("exclusive to Eliotrope");
        expect(en).not.toMatch(/amplifies? (all )?(allied|ally)|Multiplies/i);
    });

    it("Overlay FR/EN : Pandawa ne porte pas le Gigalodon, Eliotrope n'amplifie plus les alliés, T2 sans portails", () => {
        for (const [label, data] of [["FR", RAIDS_DATA], ["EN", RAIDS_DATA_EN]] as const) {
            const giga = data.gigalodon;
            expect(giga, label).toBeDefined();
            const classes = giga!.burstOpti?.classes ?? [];
            const pandawa = classes.find((c) => c.classId === "pandawa");
            const eliotrope = classes.find((c) => c.classId === "eliotrope");
            expect(pandawa?.keySpells ?? "", label).not.toMatch(/portage|placement CaC|carry out/i);
            expect(pandawa?.keySpells ?? "", label).toMatch(/indéplaçable|cannot be moved/i);
            expect(eliotrope?.keySpells ?? "", label).not.toMatch(/amplification max|maximi[sz]e all/i);
            expect(eliotrope?.keySpells ?? "", label).toMatch(/3\.8/);
            const step8 = (giga!.steps ?? []).find((s) => s.id === "step-8");
            const t2 = (step8?.strategy ?? []).find((r) => /^(T2|Turn 2)\b/i.test(r));
            expect(t2, label).toBeDefined();
            expect(t2 ?? "", label).not.toMatch(/portail|portal/i);

            const sanc = data["jardin-eternel"];
            expect(sanc, label).toBeDefined();
            const sancElio = (sanc!.burstOpti?.classes ?? []).find((c) => c.classId === "eliotrope");
            expect(sancElio?.keySpells ?? "", label).toMatch(/3\.8/);
            expect(sancElio?.keySpells ?? "", label).toMatch(/portée\/LdV|range\/LoS/i);
            expect(sancElio?.keySpells ?? "", label).not.toMatch(/amplif/i);
        }
    });
});
