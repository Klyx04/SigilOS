/**
 * Preview build — onglet « Arme » et calcul des dégâts d'arme.
 *
 * Le format des lignes de dégâts d'arme est celui **mesuré** sur le client Dofusbook
 * (`items[].effects` : `dn/dt/df/de/da` = dégâts de base par élément, `vn…` = vol de vie,
 * `dme` = meilleur élément ; `items[].weapon.cc_bonus/cc_hits` = CC + dégâts du jet critique).
 * La règle est fail-open : arme absente ou jet incomplet ⇒ `null`, aucune valeur inventée.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { computeWeaponDamage } from "@/lib/dofus-weapons";
import { processDofusbookRawData } from "@/lib/dofusbook-utils";
import type { BuildStatsForSpells } from "@/lib/dofus-spells";
import { readPreviewSources } from "./preview-sources";

function stats(overrides: Partial<BuildStatsForSpells> = {}): BuildStatsForSpells {
    return {
        elements: { fo: 0, in: 0, ch: 0, ag: 0, sa: 0, pu: 0, ...(overrides.elements ?? {}) },
        damages: {
            neutre: 0, terre: 0, feu: 0, eau: 0, air: 0,
            general: 0, critique: 0, poussee: 0,
            armes: 0, sorts: 0, melee: 0, distance: 0,
            ...(overrides.damages ?? {}),
        },
    };
}

describe("computeWeaponDamage — jets normaux et critiques", () => {
    it("applique stat élémentaire + Puissance, dommages fixes, % Do Armes + % Mêlée, et le CC de l'arme", () => {
        const build = stats({
            elements: { fo: 0, in: 300, ch: 0, ag: 0, sa: 0, pu: 100 },
            damages: {
                neutre: 0, terre: 0, feu: 50, eau: 0, air: 0,
                general: 10, critique: 20, poussee: 0,
                armes: 10, sorts: 100, melee: 20, distance: 0,
            },
        });
        const res = computeWeaponDamage(
            {
                effects: [{ code: "df", min: 10, max: 20, value: 20 }],
                weapon: { critChance: 10, critBonus: 5, rangeMax: 1 },
            },
            build,
        );

        expect(res).not.toBeNull();
        expect(res!.kind).toBe("melee");
        expect(res!.percent).toBe(30); // % Do Armes 10 + % Mêlée 20 — % Do Sorts ignoré
        expect(res!.critBonus).toBe(5);
        expect(res!.critChance).toBe(10);
        expect(res!.baseMin).toBe(10);
        expect(res!.baseMax).toBe(20);
        expect(res!.min).toBe(143);
        expect(res!.max).toBe(208);
        expect(res!.critMin).toBe(201);
        expect(res!.critMax).toBe(266);
        expect(res!.lines).toHaveLength(1);
        expect(res!.lines[0]).toMatchObject({
            element: "feu",
            baseMin: 10,
            baseMax: 20,
            min: 143,
            max: 208,
            critMin: 201,
            critMax: 266,
            elementStat: 300,
        });
    });

    it("lit la portée et les CC bruts du payload (`cc_bonus`, `cc_hits`, `po_max`) et applique le % Distance", () => {
        const build = stats({
            elements: { fo: 0, in: 0, ch: 100, ag: 0, sa: 0, pu: 0 },
            damages: {
                neutre: 0, terre: 0, feu: 0, eau: 0, air: 0,
                general: 0, critique: 5, poussee: 0,
                armes: 5, sorts: 0, melee: 50, distance: 15,
            },
        });
        const res = computeWeaponDamage(
            {
                effects: [{ code: "de", min: 10, max: 20 }],
                weapon: { cc_bonus: 15, cc_hits: 7, po_max: 6 },
            },
            build,
        );

        expect(res).not.toBeNull();
        expect(res!.kind).toBe("distance");
        expect(res!.percent).toBe(20); // 5 + 15 ; % Mêlée 50 ignoré
        expect(res!.critChance).toBe(15);
        expect(res!.critBonus).toBe(7);
        expect(res!.min).toBe(24);
        expect(res!.max).toBe(48);
        expect(res!.critMin).toBe(46);
        expect(res!.critMax).toBe(70);
    });

    it("applique `% Dommages finaux` en dernier, une seule fois", () => {
        const res = computeWeaponDamage(
            { effects: [{ code: "dt", min: 10, max: 20 }] },
            stats({ damages: { neutre: 0, terre: 0, feu: 0, eau: 0, air: 0, general: 0, critique: 0, poussee: 0, armes: 0, sorts: 0, melee: 0, distance: 0, finaux: 20 } }),
        );

        expect(res).not.toBeNull();
        expect(res!.min).toBe(12);
        expect(res!.max).toBe(24);
        expect(res!.critMin).toBe(12);
        expect(res!.critMax).toBe(24);
    });
});

describe("computeWeaponDamage — élément et portée", () => {
    it("le Neutre d'une arme utilise la Force (règle Dofusbook mesurée)", () => {
        const build = stats({
            elements: { fo: 100, in: 999, ch: 0, ag: 0, sa: 0, pu: 0 },
            damages: { neutre: 5, terre: 0, feu: 0, eau: 0, air: 0, general: 0, critique: 0, poussee: 0, armes: 0, sorts: 0, melee: 0, distance: 0 },
        });
        const res = computeWeaponDamage({ effects: [{ code: "dn", min: 10, max: 10 }] }, build);

        expect(res).not.toBeNull();
        expect(res!.lines[0].element).toBe("neutre");
        // floor(10 × 2) + 5 = 25 — l'Intelligence (999) n'entre pas dans le Neutre.
        expect(res!.min).toBe(25);
        expect(res!.max).toBe(25);
        expect(res!.critMin).toBe(25);
        expect(res!.critMax).toBe(25);
    });

    it("portée inconnue : seul `% Do Armes` s'applique (aucune supposition mêlée/distance)", () => {
        const res = computeWeaponDamage(
            { effects: [{ code: "dn", min: 10, max: 10 }] },
            stats({ damages: { neutre: 0, terre: 0, feu: 0, eau: 0, air: 0, general: 0, critique: 0, poussee: 0, armes: 10, sorts: 0, melee: 50, distance: 50 } }),
        );

        expect(res).not.toBeNull();
        expect(res!.kind).toBe("unknown");
        expect(res!.percent).toBe(10);
        expect(res!.min).toBe(11);
        expect(res!.max).toBe(11);
    });

    it("`dme` (meilleur élément) choisit l'élément à la plus haute caractéristique", () => {
        const res = computeWeaponDamage(
            { effects: [{ code: "dme", min: 10, max: 10 }] },
            stats({ elements: { fo: 500, in: 100, ch: 0, ag: 0, sa: 0, pu: 0 } }),
        );

        expect(res).not.toBeNull();
        expect(res!.lines).toHaveLength(1);
        expect(res!.lines[0].element).toBe("terre");
        expect(res!.lines[0].isBestElement).toBe(true);
        expect(res!.min).toBe(60);
        expect(res!.max).toBe(60);
    });
});

describe("computeWeaponDamage — cumul des lignes et cas limites (fail-open)", () => {
    it("cumule plusieurs lignes (dégâts directs + vol de vie) dans les totaux", () => {
        const res = computeWeaponDamage(
            {
                effects: [
                    { code: "dn", min: 10, max: 10 },
                    { code: "vn", min: 5, max: 5 },
                ],
            },
            stats(),
        );

        expect(res).not.toBeNull();
        expect(res!.lines).toHaveLength(2);
        expect(res!.lines[1]).toMatchObject({ element: "neutre", steal: true, min: 5, max: 5 });
        expect(res!.min).toBe(15);
        expect(res!.max).toBe(15);
    });

    it("ignore une ligne incomplète et ne garde que les lignes valides", () => {
        const res = computeWeaponDamage(
            {
                effects: [
                    { code: "dn", min: 10, max: 10 },
                    { code: "dt", min: 5 }, // max manquant
                    { code: "zzz", min: 1, max: 2 }, // code inconnu
                    { code: "pvn", min: 10, max: 20 }, // soin, jamais des dégâts
                ],
            },
            stats(),
        );

        expect(res).not.toBeNull();
        expect(res!.lines).toHaveLength(1);
        expect(res!.lines[0].element).toBe("neutre");
        expect(res!.min).toBe(10);
    });

    it("retourne `null` quand l'arme est absente ou sans jet de base exploitable", () => {
        expect(computeWeaponDamage(null, stats())).toBeNull();
        expect(computeWeaponDamage(undefined, stats())).toBeNull();
        expect(computeWeaponDamage({ effects: [] }, stats())).toBeNull();
        expect(computeWeaponDamage({ effects: [{ code: "dn", min: 10 }] }, stats())).toBeNull();
        expect(computeWeaponDamage({ effects: [{ code: "dn", min: Number.NaN, max: 10 }] }, stats())).toBeNull();
        expect(computeWeaponDamage({ effects: [{ code: "dn", min: 0, max: 0 }] }, stats())).toBeNull();
        expect(computeWeaponDamage({ effects: [{ code: "dn", min: -5, max: -1 }] }, stats())).toBeNull();
        expect(computeWeaponDamage({ effects: [{ code: "pvn", min: 10, max: 20 }] }, stats())).toBeNull();
    });
});

describe("processDofusbookRawData — format d'arme mesuré (type D/E, dw, weapon)", () => {
    it("conserve les lignes d'arme, les métadonnées `weapon`, et ne les confond plus avec les stats", () => {
        const raw = {
            stuff: {
                name: "Build arme",
                character_level: 200,
                stuffItem: { ar: 100 },
                stuffCarac: {},
                stuffFm: { fm: {} },
                stuffFmItem: {},
            },
            items: [{
                id: 100,
                name: "Épée test",
                picture: 1,
                official: 1,
                level: 200,
                type: "Épée",
                weapon: { pa_cost: 4, po_min: 1, po_max: 1, cc_bonus: 10, cc_hits: 5, hits_count: 1 },
                effects: [
                    { name: "df", type: "D", min: 10, max: 20 },
                    { name: "da", type: "D", min: 9, max: 18 },
                    { name: "dw", type: "E", min: 10, max: 10 },
                    { name: "dmg", type: "E", min: 5, max: 5 },
                    { name: "deg", type: "E", min: 20, max: 20 },
                ],
            }],
            cloths: [],
        };
        const data = processDofusbookRawData("1", raw);

        expect(data.items?.ar?.weapon).toEqual({
            critChance: 10,
            critBonus: 5,
            rangeMin: 1,
            rangeMax: 1,
            apCost: 4,
            hitsCount: 1,
        });
        expect(data.items?.ar?.effects).toContainEqual({ code: "df", min: 10, max: 20, value: 20, type: "D" });
        // Les lignes `type: "D"` sont des dégâts d'arme, jamais des stats du build.
        expect(data.damages?.feu).toBe(0);
        expect(data.damages?.air).toBe(0);
        expect(data.damages?.general).toBe(5); // `dmg`
        expect(data.damages?.armes).toBe(10); // `dw` (et non la ligne d'arme Air `da`)
        expect(data.damages?.finaux).toBe(20); // `deg`
    });
});

describe("garde source — onglet Arme branché dans la preview", () => {
    const PREVIEW = readPreviewSources();
    const WEAPON_TAB = readFileSync("src/components/dofus/dofus-weapon-tab.tsx", "utf8");

    it("ajoute l'onglet Arme sans retirer ni réordonner les onglets existants", () => {
        expect(PREVIEW).toContain('id: "arme"');
        expect(PREVIEW).toContain('label: "Arme"');
        const ids = [...PREVIEW.matchAll(/id: "(build|sorts|equipement|arme)"/g)].map((m) => m[1]);
        expect(ids).toEqual(["build", "sorts", "equipement", "arme"]);
        expect(PREVIEW).toContain('import { DofusWeaponTab } from "@/components/dofus/dofus-weapon-tab";');
        expect(PREVIEW).toMatch(/activeTab === "arme"/);
        expect(PREVIEW).toContain("<DofusWeaponTab");
    });

    it("l'onglet dédié passe par computeWeaponDamage et garde un état vide explicite", () => {
        expect(WEAPON_TAB).toContain('from "@/lib/dofus-weapons"');
        expect(WEAPON_TAB).toContain("computeWeaponDamage(");
        expect(WEAPON_TAB).toContain("Aucune arme équipée");
        expect(WEAPON_TAB).not.toMatch(/font-black|rounded-(?:2xl|3xl)|backdrop-blur|shadow-/);
    });
});
