import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import {
    DRACORUNE_DEFINITIONS,
    DRACORUNE_FORBIDDEN_SETS,
    DRACORUNE_RESISTANCE_ELEMENTS,
    DRACORUNE_TYPES,
    applyDracoruneToStats,
    buildDracoruneFields,
    dracoruneIconUrl,
    dracoruneLabel,
    dracoruneTargetLabel,
    elementOfStatLabel,
    isElementalCharacteristicLabel,
    isElementalDamageLabel,
    marketDracoruneFieldsSchema,
    resistanceElementOfLabel,
    validateDracoruneDeclaration,
} from "@/lib/market/dracorunes";

const ROOT = process.cwd();

describe("Marché 3.8 — référentiel des 6 Dracorunes", () => {
    it("expose les 6 runes avec une icône officielle locale existante", () => {
        expect([...DRACORUNE_TYPES]).toEqual(["EMERAUDE", "TURQUOISE", "POURPRE", "OCRE", "IVOIRE", "EBENE"]);
        for (const type of DRACORUNE_TYPES) {
            const def = DRACORUNE_DEFINITIONS[type];
            expect(def.label).toContain("Dracorune");
            expect(existsSync(path.join(ROOT, "public", def.iconUrl)), def.iconUrl).toBe(true);
            expect(dracoruneIconUrl(type)).toBe(def.iconUrl);
            expect(dracoruneLabel(type)).toBe(def.label);
        }
        expect(dracoruneIconUrl("INCONNUE")).toBeNull();
    });

    it("mappe les 4 runes élémentaires vers leur caractéristique et leurs dommages", () => {
        expect(DRACORUNE_DEFINITIONS.EMERAUDE).toMatchObject({ element: "Air", statLabel: "Agilité", damageLabel: "Dommages Air" });
        expect(DRACORUNE_DEFINITIONS.TURQUOISE).toMatchObject({ element: "Eau", statLabel: "Chance", damageLabel: "Dommages Eau" });
        expect(DRACORUNE_DEFINITIONS.POURPRE).toMatchObject({ element: "Feu", statLabel: "Intelligence", damageLabel: "Dommages Feu" });
        expect(DRACORUNE_DEFINITIONS.OCRE).toMatchObject({ element: "Terre", statLabel: "Force", damageLabel: "Dommages Terre" });
        expect(DRACORUNE_DEFINITIONS.EBENE.ratio).toBe(0.7);
        expect(DRACORUNE_RESISTANCE_ELEMENTS).toEqual(["Neutre", "Terre", "Feu", "Eau", "Air"]);
        expect(DRACORUNE_FORBIDDEN_SETS).toEqual(expect.arrayContaining(["volkorne", "boreale", "nocturlabe"]));
    });

    it("reconnaît les libellés élémentaires et de résistance", () => {
        expect(isElementalCharacteristicLabel("Force")).toBe(true);
        expect(isElementalCharacteristicLabel("Agilité")).toBe(true);
        expect(isElementalCharacteristicLabel("Vitalité")).toBe(false);
        expect(isElementalDamageLabel("Dommages Feu")).toBe(true);
        expect(isElementalDamageLabel("Dommages critiques")).toBe(false);
        expect(elementOfStatLabel("Dommages Terre")).toBe("Terre");
        expect(elementOfStatLabel("Chance")).toBe("Eau");
        expect(resistanceElementOfLabel("Résistance Feu")).toBe("Feu");
        expect(resistanceElementOfLabel("Résistance Feu (%)")).toBe("Feu");
        expect(resistanceElementOfLabel("Résistance Mêlée")).toBeNull();
    });

    it("accepte les 4 champs nullables et refuse un type inconnu", () => {
        expect(marketDracoruneFieldsSchema.safeParse({}).success).toBe(true);
        expect(
            marketDracoruneFieldsSchema.safeParse({
                dracoruneType: "EMERAUDE",
                dracoruneLabel: "Dracorune Émeraude",
                dracoruneFrom: "Force",
                dracoruneTo: "Agilité",
            }).success
        ).toBe(true);
        expect(marketDracoruneFieldsSchema.safeParse({ dracoruneType: "DRAGON" }).success).toBe(false);
    });
});

describe("Marché 3.8 — gardes Dracorune (bloquer l'impossible, tolérer le reste)", () => {
    const base = {
        isEquipmentListing: true,
        forgeAllowed: true,
        itemSetName: "Panoplie du Katcheur",
        stats: [
            { label: "Force", actualValue: 100 },
            { label: "Dommages Terre", actualValue: 10 },
        ],
    };

    it("accepte une Dracorune valide et refuse les exclusivités", () => {
        expect(validateDracoruneDeclaration({ ...base, dracoruneType: "EMERAUDE" })).toBeNull();
        expect(validateDracoruneDeclaration({ ...base, dracoruneType: null })).toBeNull();
        expect(validateDracoruneDeclaration({ ...base, dracoruneType: "DRAGON" })).toContain("inconnue");
        expect(validateDracoruneDeclaration({ ...base, dracoruneType: "EMERAUDE", isEquipmentListing: false })).toContain("équipement");
        expect(validateDracoruneDeclaration({ ...base, dracoruneType: "EMERAUDE", forgeAllowed: false })).toContain("ne peut pas");
        for (const set of ["Panoplie Volkorne", "Tenue Boréale", "Panoplie Nocturlabe"]) {
            expect(
                validateDracoruneDeclaration({ ...base, dracoruneType: "EMERAUDE", itemSetName: set })
            ).toContain("panoplie");
        }
        expect(validateDracoruneDeclaration({ ...base, dracoruneType: "EMERAUDE", itemSetName: "Panoplie du Katcheur" })).toBeNull();
    });

    it("refuse une cible déjà présente sur l'objet (élémentaire et Ivoire)", () => {
        expect(
            validateDracoruneDeclaration({
                ...base,
                dracoruneType: "OCRE",
                stats: [{ label: "Force", actualValue: 50 }],
            })
        ).toContain("déjà présente");
        expect(
            validateDracoruneDeclaration({
                ...base,
                dracoruneType: "EMERAUDE",
                stats: [{ label: "Dommages Air", actualValue: 5 }],
            })
        ).toContain("déjà présents");
        expect(
            validateDracoruneDeclaration({
                ...base,
                dracoruneType: "IVOIRE",
                dracoruneTo: "Résistance Feu",
                stats: [{ label: "Résistance Feu (%)", actualValue: 10 }],
            })
        ).toContain("déjà présente");
        expect(
            validateDracoruneDeclaration({
                ...base,
                dracoruneType: "IVOIRE",
                dracoruneTo: "Résistance Eau",
                stats: [{ label: "Résistance Feu (%)", actualValue: 10 }],
            })
        ).toBeNull();
        expect(validateDracoruneDeclaration({ ...base, dracoruneType: "IVOIRE" })).toContain("cible");
    });

    it("Ébène exige au moins un élément positif et tolère les malus", () => {
        expect(
            validateDracoruneDeclaration({
                ...base,
                dracoruneType: "EBENE",
                stats: [{ label: "Force", actualValue: 100 }],
            })
        ).toBeNull();
        expect(
            validateDracoruneDeclaration({
                ...base,
                dracoruneType: "EBENE",
                stats: [{ label: "Force", actualValue: -50 }],
            })
        ).toContain("positif");
    });

    it("construit les champs persistés (label, from, to) et les cibles lisibles", () => {
        expect(dracoruneTargetLabel("EMERAUDE")).toBe("Agilité");
        expect(dracoruneTargetLabel("IVOIRE", "Eau")).toBe("Résistance Eau");
        expect(dracoruneTargetLabel("EBENE")).toBe("Puissance + Dommages");
        expect(
            buildDracoruneFields({
                type: "EMERAUDE",
                stats: [
                    { label: "Force", actualValue: 100 },
                    { label: "Dommages Feu", actualValue: 10 },
                ],
            })
        ).toEqual({
            dracoruneType: "EMERAUDE",
            dracoruneLabel: "Dracorune Émeraude",
            dracoruneFrom: "Force + Dommages Feu",
            dracoruneTo: "Agilité",
        });
        expect(
            buildDracoruneFields({
                type: "IVOIRE",
                target: "Eau",
                stats: [{ label: "Résistance Feu", actualValue: 10 }, { label: "Résistance Feu (%)", actualValue: 5 }],
            }).dracoruneFrom
        ).toBe("Feu");
        expect(buildDracoruneFields({ type: "EBENE", stats: [] }).dracoruneFrom).toBe("Éléments positifs");
    });
});

describe("Marché 3.8 — transformation pure des statistiques", () => {
    it("convertit les caractéristiques et dommages élémentaires vers l'élément cible (100 %)", () => {
        const out = applyDracoruneToStats(
            [
                { label: "Force", value: 100 },
                { label: "Dommages Terre", value: 10 },
                { label: "Vitalité", value: 200 },
                { label: "Dommages Feu", value: 5 },
            ],
            "EMERAUDE"
        );
        expect(out).toEqual([
            { label: "Agilité", value: 100 },
            { label: "Dommages Air", value: 15 },
            { label: "Vitalité", value: 200 },
        ]);
    });

    it("Ivoire convertit les résistances fixes et % vers la cible choisie", () => {
        const out = applyDracoruneToStats(
            [
                { label: "Résistance Feu", value: 15 },
                { label: "Résistance Feu (%)", value: 8 },
                { label: "Résistance Mêlée (%)", value: 12 },
                { label: "Résistance Eau", value: 20 },
            ],
            "IVOIRE",
            "Terre"
        );
        expect(out).toEqual([
            { label: "Résistance Terre", value: 35 },
            { label: "Résistance Terre (%)", value: 8 },
            { label: "Résistance Mêlée (%)", value: 12 },
        ]);
    });

    it("fusionne la caractéristique cible déjà présente au lieu de dupliquer la ligne", () => {
        const out = applyDracoruneToStats(
            [
                { label: "Agilité", value: 20 },
                { label: "Force", value: 200 },
                { label: "Intelligence", value: 110 },
                { label: "Dommages Air", value: 4 },
                { label: "Dommages Terre", value: 6 },
            ],
            "EMERAUDE"
        );
        expect(out).toEqual([
            { label: "Agilité", value: 330 },
            { label: "Dommages Air", value: 10 },
        ]);
    });

    it("Ébène prend la valeur la plus haute × 0,70 et conserve les malus", () => {
        const out = applyDracoruneToStats(
            [
                { label: "Force", value: 100 },
                { label: "Chance", value: 50 },
                { label: "Dommages Terre", value: 10 },
                { label: "Dommages Eau", value: 5 },
                { label: "Dommages Feu", value: -10 },
                { label: "Vitalité", value: 200 },
            ],
            "EBENE"
        );
        expect(out).toEqual([
            { label: "Dommages Feu", value: -10 },
            { label: "Vitalité", value: 200 },
            { label: "Puissance", value: 70 },
            { label: "Dommages", value: 7 },
        ]);
    });
});
