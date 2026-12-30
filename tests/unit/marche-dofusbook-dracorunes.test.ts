import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    applyDofusbookDracorune,
    detectDofusbookDracorune,
    parseDracoruneTypeLabel,
} from "@/lib/market/dofusbook-dracorunes";
import { applyVariantsToBuild } from "@/lib/dofus-variant-utils";
import type { DofusbookItem, DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { readPreviewSources } from "./preview-sources";

/** Build Dofusbook minimal mais cohérent (caractéristiques ventilées items/base/parcho). */
function buildPreview(overrides: Partial<DofusbookPreviewData> = {}): DofusbookPreviewData {
    const item: DofusbookItem = {
        id: 1,
        name: "Épée de test",
        picture: 10,
        official: 10,
        level: 200,
        typeName: "Épée",
        effects: [
            { code: "fo", min: 200, max: 200, value: 200 },
            { code: "in", min: 110, max: 110, value: 110 },
            { code: "ch", min: 50, max: 50, value: 50 },
            { code: "ag", min: 20, max: 20, value: 20 },
        ],
    };
    return {
        v: 2,
        id: 123,
        name: "Build test",
        level: 200,
        className: "Iop",
        classId: 8,
        stats: {
            pa: 7,
            pm: 3,
            po: 0,
            vit: 3050,
            ini: 1000,
            pp: 100,
            cc: 0,
            invo: 1,
            so: 0,
            retpa: 0,
            retpm: 0,
            epa: 0,
            epm: 0,
            tacle: 2,
            fuite: 2,
            pod: 0,
        },
        elements: { fo: 300, in: 110, ch: 50, ag: 20, sa: 100, pu: 40 },
        resists: { neutre: 10, terre: 5, feu: 20, eau: 15, air: 0, critique: 7 },
        damages: {
            neutre: 0,
            terre: 20,
            feu: 10,
            eau: 0,
            air: 0,
            general: 5,
            critique: 30,
            poussee: 0,
            armes: 0,
            sorts: 0,
            melee: 0,
            distance: 0,
        },
        characteristics: {
            vi: { total: 0, items: 0, base: 0, scroll: 0 },
            sa: { total: 100, items: 60, base: 20, scroll: 20 },
            fo: { total: 300, items: 200, base: 50, scroll: 50 },
            in: { total: 110, items: 110, base: 0, scroll: 0 },
            ch: { total: 50, items: 50, base: 0, scroll: 0 },
            ag: { total: 20, items: 20, base: 0, scroll: 0 },
            pu: { total: 40, items: 40, base: 0, scroll: 0 },
        },
        items: { ar: item },
        cloths: [],
        smithmagic: {},
        ...overrides,
    };
}

describe("Marché 4c — détection Dracorune sur un build Dofusbook", () => {
    it("normalise accents, casse et séparateurs pour les 6 Dracorunes", () => {
        const cases = [
            ["Dracorune Émeraude", "EMERAUDE"],
            ["dracorune_turquoise", "TURQUOISE"],
            ["DRACORUNE POURPRE", "POURPRE"],
            ["Dracorune Ocre", "OCRE"],
            ["dracorune ivoire", "IVOIRE"],
            ["Dracorune d'Ébène", "EBENE"],
        ] as const;
        for (const [label, expected] of cases) {
            expect(parseDracoruneTypeLabel(label), label).toBe(expected);
            expect(detectDofusbookDracorune({ ...buildPreview(), dracoruneType: label as never })?.type, label).toBe(expected);
            expect(detectDofusbookDracorune({ ...buildPreview(), dracoruneLabel: label } as never)?.type, label).toBe(expected);
        }
    });

    it("accepte un identifiant structuré exact ou préfixé, sans accent", () => {
        expect(parseDracoruneTypeLabel("EMERAUDE")).toBe("EMERAUDE");
        expect(parseDracoruneTypeLabel("dracorune_ebene")).toBe("EBENE");
        expect(parseDracoruneTypeLabel("Dracorune Pourpre")).toBe("POURPRE");
        expect(detectDofusbookDracorune({ ...buildPreview(), dracoruneType: "EMERAUDE" } as never)?.type).toBe("EMERAUDE");
    });

    it("détecte la Dracorune déclarée dans un libellé d'objet ou d'effet", () => {
        const viaItemName = buildPreview({
            items: {
                ce: {
                    id: 2,
                    name: "Ceinture — Dracorune Turquoise",
                    picture: 20,
                    official: 20,
                },
            },
        });
        expect(detectDofusbookDracorune(viaItemName)).toMatchObject({ type: "TURQUOISE", target: null });

        const viaEffect = buildPreview({
            items: {
                ce: {
                    id: 2,
                    name: "Ceinture",
                    picture: 20,
                    official: 20,
                    effects: [{ code: "dracorune", min: 0, max: 0, value: 0, label: "DRACORUNE ÉBÈNE" } as never],
                },
            },
        });
        expect(detectDofusbookDracorune(viaEffect)).toMatchObject({ type: "EBENE" });
    });

    it("extrait la cible Ivoire d'un champ ou d'un libellé normalisé", () => {
        expect(
            detectDofusbookDracorune({
                ...buildPreview(),
                dracoruneType: "IVOIRE",
                dracoruneTo: "Résistance Feu",
            } as never)
        ).toEqual({ type: "IVOIRE", target: "Feu" });

        expect(
            detectDofusbookDracorune({
                ...buildPreview(),
                items: {
                    am: {
                        id: 3,
                        name: "Amulette — Dracorune Ivoire (Résistance Eau (%))",
                        picture: 30,
                        official: 30,
                    },
                },
            })
        ).toEqual({ type: "IVOIRE", target: "Eau" });

        expect(
            detectDofusbookDracorune({
                ...buildPreview(),
                dracorune: { type: "ivoire", target: "neutre" },
            } as never)
        ).toEqual({ type: "IVOIRE", target: "Neutre" });
    });

    it("reste fail-open sans invention : absent, inconnu, ambigu ou cible invalide", () => {
        const plain = buildPreview();
        expect(detectDofusbookDracorune(plain)).toBeNull();
        const untouched = applyDofusbookDracorune(plain);
        expect(untouched.declaration).toBeNull();
        expect(untouched.changed).toBe(false);
        expect(untouched.data).toBe(plain);

        // Un objet qui s'appelle simplement « Dofus Émeraude » n'est PAS une Dracorune.
        const dofus = buildPreview({
            items: {
                d1: { id: 4, name: "Dofus Émeraude", picture: 40, official: 40 },
            },
        });
        expect(detectDofusbookDracorune(dofus)).toBeNull();

        // Libellé inconnu : aucune rune inventée.
        expect(detectDofusbookDracorune({ ...buildPreview(), dracoruneLabel: "Dracorune Dragon" } as never)).toBeNull();

        // Deux Dracorunes contradictoires : ambigu ⇒ fail-open.
        const conflict = buildPreview({
            items: {
                ar: { id: 1, name: "Épée Dracorune Émeraude", picture: 10, official: 10 },
                ce: { id: 2, name: "Ceinture Dracorune Ocre", picture: 20, official: 20 },
            },
        });
        expect(detectDofusbookDracorune(conflict)).toBeNull();

        // Cible Ivoire hors éléments de résistance : pas de transformation.
        const badTarget = { ...buildPreview(), dracoruneType: "IVOIRE", dracoruneTo: "Résistance Mêlée" } as never;
        expect(detectDofusbookDracorune(badTarget)).toEqual({ type: "IVOIRE", target: null });
        const out = applyDofusbookDracorune(badTarget);
        expect(out.changed).toBe(false);
        expect(out.data).toBe(badTarget);
    });

    it("ne fabrique jamais de Dracorune à partir du seul payload réel (aucun champ rune)", () => {
        // Payload « forme Dofusbook » : stuff/items/cloths/stuffFmItem, aucune mention Dracorune.
        const realShape = {
            stuff: {
                name: "Build réel",
                character_level: 200,
                stuffItem: { ar: 1 },
                stuffCarac: { base_fo: 50, scroll_fo: 50 },
                stuffFm: { fm: {} },
                stuffFmItem: { ar: { fo: 250 } },
            },
            items: [
                {
                    id: 1,
                    name: "Épée de test",
                    picture: 10,
                    official: 10,
                    effects: [{ name: "fo", min: 200, max: 200, value: 200 }],
                },
            ],
            cloths: [],
        };
        expect(detectDofusbookDracorune(realShape)).toBeNull();
    });
});

describe("Marché 4c — transformation effective des stats Dofusbook", () => {
    it("Émeraude convertit la part équipement avant les sorts, en préservant base et parchotage", () => {
        const original = { ...buildPreview(), dracoruneType: "EMERAUDE" } as DofusbookPreviewData;
        const before = JSON.stringify(original);
        const res = applyDofusbookDracorune(original);

        expect(res.declaration).toEqual({ type: "EMERAUDE", target: null });
        expect(res.changed).toBe(true);
        expect(res.data).not.toBe(original);
        expect(JSON.stringify(original)).toBe(before); // aucune mutation

        // Part équipement : Force 200 + Intel 110 + Chance 50 ⇒ Agilité 20 + 360 = 380.
        // Base + parchotage Force (50 + 50) restent Force ⇒ 100.
        expect(res.data?.elements).toMatchObject({ fo: 100, in: 0, ch: 0, ag: 380, sa: 100, pu: 40 });
        expect(res.data?.characteristics?.fo).toMatchObject({ total: 100, items: 0, base: 50, scroll: 50 });
        expect(res.data?.characteristics?.ag).toMatchObject({ total: 380, items: 380, base: 0, scroll: 0 });

        // Dommages élémentaires : Terre 20 + Feu 10 ⇒ Air 30, Généraux et critiques inchangés.
        expect(res.data?.damages).toMatchObject({ terre: 0, feu: 0, air: 30, general: 5, critique: 30 });
        // Résistances et stats vitales inchangées.
        expect(res.data?.resists).toMatchObject({ neutre: 10, terre: 5, feu: 20, eau: 15 });
        expect(res.data?.stats.vit).toBe(3050);
        // Somme des 4 éléments constante en élémentaire ⇒ initiative inchangée.
        expect(res.data?.stats.ini).toBe(1000);
    });

    it("Ivoire convertit toutes les résistances % vers la cible choisie", () => {
        const res = applyDofusbookDracorune({
            ...buildPreview(),
            dracoruneType: "IVOIRE",
            dracoruneTo: "Feu",
        } as DofusbookPreviewData);
        expect(res.declaration).toEqual({ type: "IVOIRE", target: "Feu" });
        expect(res.data?.resists).toMatchObject({
            neutre: 0,
            terre: 0,
            feu: 50,
            eau: 0,
            air: 0,
            critique: 7,
        });
        // Éléments et dommages ne bougent pas pour Ivoire.
        expect(res.data?.elements).toEqual(buildPreview().elements);
        expect(res.data?.damages).toEqual(buildPreview().damages);
    });

    it("Ébène fusionne les éléments positifs (70 % du plus haut) et harmonise les stats dérivées", () => {
        const res = applyDofusbookDracorune({
            ...buildPreview(),
            dracoruneType: "EBENE",
        } as DofusbookPreviewData);

        // Force 200 (max) × 0,70 = 140 Puissance ; base/parcho Force conservés (100).
        expect(res.data?.elements).toMatchObject({ fo: 100, in: 0, ch: 0, ag: 0, pu: 180 });
        expect(res.data?.characteristics?.pu).toMatchObject({ total: 180, items: 180 });
        // Dommages : Terre 20 (max) × 0,70 = 14 ajoutés aux Dommages généraux 5 ⇒ 19.
        expect(res.data?.damages).toMatchObject({ terre: 0, feu: 0, general: 19, critique: 30 });
        // Initiative = somme des 4 éléments + bonus : 480 → 100 ⇒ −380.
        expect(res.data?.stats.ini).toBe(620);
        // Tacle/Fuite (socle floor(Agilité / 10)) : 2 → 0 ; Prospection floor(Chance / 10) : 100 → 95.
        expect(res.data?.stats.tacle).toBe(0);
        expect(res.data?.stats.fuite).toBe(0);
        expect(res.data?.stats.pp).toBe(95);
    });

    it("transforme avant les variantes : un delta de variante s'ajoute aux stats draconisées", () => {
        const withRune = applyDofusbookDracorune({
            ...buildPreview(),
            dracoruneType: "EMERAUDE",
        } as DofusbookPreviewData).data!;

        const variant: DofusbookItem = {
            id: 99,
            name: "Cape de variante",
            picture: 99,
            official: 99,
            effects: [{ code: "fo", min: 100, max: 100, value: 100 }],
        };
        const updated = applyVariantsToBuild(withRune, { ca: variant });
        expect(updated).not.toBeNull();
        // La Force de la variante reste Force (elle arrive APRÈS la Dracorune) : 100 + 100 = 200.
        // L'Agilité transformée n'est pas re-convertie : 380.
        expect(updated?.elements).toMatchObject({ fo: 200, ag: 380, in: 0, ch: 0 });
    });

    it("laisse intact un build sans déclaration (non-régression du calcul existant)", () => {
        const plain = buildPreview();
        const out = applyDofusbookDracorune(plain);
        expect(out.data).toBe(plain);
        expect(out.data?.elements).toEqual({ fo: 300, in: 110, ch: 50, ag: 20, sa: 100, pu: 40 });
        expect(out.data?.damages).toMatchObject({ terre: 20, feu: 10, air: 0, general: 5 });
        expect(out.data?.resists).toMatchObject({ neutre: 10, terre: 5, feu: 20, eau: 15 });
    });

    it("branche le module dans la preview avant variantes et sorts (source unique)", () => {
        const source = readPreviewSources();
        expect(source).toContain("applyDofusbookDracorune(data)");
        expect(source).toContain("applyVariantsToBuild(data, variants, resolvedItemSets)");
        const dracoruneIndex = source.indexOf("applyDofusbookDracorune(data)");
        const variantIndex = source.indexOf("applyVariantOverlay(baseData, variants, resolvedItemSets)");
        const spellsIndex = source.indexOf("spellsBuild((effectiveData");
        expect(dracoruneIndex).toBeGreaterThan(-1);
        expect(variantIndex).toBeGreaterThan(-1);
        expect(spellsIndex).toBeGreaterThan(-1);
        expect(dracoruneIndex).toBeLessThan(variantIndex);
        expect(variantIndex).toBeLessThan(spellsIndex);
    });
});
