import { describe, expect, it } from "vitest";
import fixture from "../fixtures/rush-sylvestre-active-blocks.json";
import { computeDofusCoverage } from "@/lib/rush-dofus-coverage";
import { DOFUSDEX_COVERAGE_INDEX } from "@/lib/dofusdex-index";

/**
 * Verrou de la **trame réelle** du guide actif (snapshot local du 26/11/2026, sans
 * donnée personnelle : titres de blocs, ordre et `questDbIds` seulement).
 *
 * La fixture synthétique de `rush-dofus-coverage.test.ts` vérifie les règles ; celle-ci
 * vérifie que le guide réel (après audit et correction Frigost du 22/12/2026) produit
 * bien les 12 cartes et les 6 Dofus traversés (Des Veilleurs redescendu à 3/15,
 * Des Glaces remonté à 29/52 après restauration des quêtes de pêche et de 651). Si le
 * guide change, le test échoue et la fixture doit être régénérée volontairement.
 */
const result = computeDofusCoverage(
    fixture.milestones,
    [],
    DOFUSDEX_COVERAGE_INDEX
);
const byId = new Map(result.cards.map((card) => [card.id, card]));

describe("couverture du guide actif — snapshot réel", () => {
    it("produit les 12 cartes à cœur complet", () => {
        expect([...byId.keys()].sort()).toEqual(
            [
                "dom_de_pin",
                "domakuro",
                "dorigami",
                "du_cauchemar",
                "ebene",
                "emeraude",
                "ivoire",
                "ocre",
                "pourpre",
                "sylvestre",
                "tachete",
                "turquoise",
            ].sort()
        );
    });

    it("Dorigami, Tacheté et Dom de Pin remontent avec leurs vrais compteurs", () => {
        expect(byId.get("dorigami")).toMatchObject({
            core: { present: 3, total: 3 },
            prereq: { present: 8, total: 8 },
        });
        expect(byId.get("tachete")).toMatchObject({
            core: { present: 3, total: 3 },
            linked: { present: 1, total: 1 },
        });
        expect(byId.get("dom_de_pin")).toMatchObject({
            core: { present: 16, total: 16 },
        });
    });

    it("les blocs ne gonflent plus les compteurs", () => {
        expect(byId.get("domakuro")?.core.total).toBe(8);
        expect(byId.get("du_cauchemar")?.core.total).toBe(39);
        expect(byId.get("du_cauchemar")?.linked.total).toBe(1);
        expect(byId.get("sylvestre")?.core.total).toBe(10);
        expect(byId.get("sylvestre")?.linked.total).toBe(1);
        expect(byId.get("ocre")?.core.total).toBe(8);
    });

    it("les Dofus traversés restent hors des cartes principales", () => {
        const partial = new Map(result.partial.map((card) => [card.id, card]));
        expect([...partial.keys()].sort()).toEqual([
            "abyssal",
            "argente",
            "des_glaces",
            "des_veilleurs",
            "forgelave",
            "nebuleux",
        ]);
        expect(partial.get("argente")).toMatchObject({
            core: { present: 12, total: 32 },
        });
        expect(partial.get("abyssal")).toMatchObject({
            core: { present: 5, total: 40 },
        });
        expect(partial.get("des_glaces")).toMatchObject({
            core: { present: 29, total: 52 },
        });
        expect(partial.get("des_veilleurs")).toMatchObject({
            core: { present: 3, total: 15 },
        });
        expect(partial.get("forgelave")).toMatchObject({
            core: { present: 7, total: 28 },
        });
        expect(partial.get("nebuleux")).toMatchObject({
            core: { present: 5, total: 85 },
        });
        expect(result.cards.some((card) => card.id === "argente")).toBe(false);
        expect(result.cards.some((card) => card.id === "des_veilleurs")).toBe(false);
    });

    it("un cœur complet hors module reste inconnu", () => {
        expect(result.unknown.some((card) => card.label === "Réunification")).toBe(true);
    });
});
