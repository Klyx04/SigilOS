/**
 * Effets de sort partagés (poussées / attirances DofusDB et classification).
 *
 * L'ancien onglet Simulation de la fiche stuff a été retiré ; ses helpers de fusion
 * (`mergeSimulationEffectDetails`) ont disparu avec lui, mais l'extraction des
 * poussées et la classification restent consommées par la grille tactique/overlay.
 */
import { describe, it, expect } from "vitest";

import { pushPullEffectsFromDofusDb } from "@/lib/dofus-spells";
import { classifySpellEffects } from "@/lib/dofus-spell-effects";

const damageLine = {
    label: "Dommages Feu",
    duration: null,
    triggers: [] as string[],
    masks: [] as string[],
    damage: { element: "feu" as const, min: 20, max: 25 },
    pushDistance: null,
};

describe("pushPullEffectsFromDofusDb — ids officiels DofusDB", () => {
    it("reconnaît une repousse (4/5) et sa distance", () => {
        expect(pushPullEffectsFromDofusDb([{ effectId: 5, diceNum: 3 }])).toEqual([
            { label: "Repousse de 3", pushDistance: 3 },
        ]);
        expect(pushPullEffectsFromDofusDb([{ effectId: 4, diceNum: 1 }])).toEqual([
            { label: "Repousse de 1", pushDistance: 1 },
        ]);
    });

    it("reconnaît une attirance (6/8)", () => {
        expect(pushPullEffectsFromDofusDb([{ effectId: 6, diceNum: 2 }])).toEqual([
            { label: "Attire de 2", pushDistance: 2 },
        ]);
        expect(pushPullEffectsFromDofusDb([{ effectId: 8, diceNum: 4 }])).toEqual([
            { label: "Attire de 4", pushDistance: 4 },
        ]);
    });

    it("prend la distance de `zoneDescr.param1` quand `diceNum` est absent", () => {
        expect(pushPullEffectsFromDofusDb([{ effectId: 5, zoneDescr: { param1: 2 } }])).toEqual([
            { label: "Repousse de 2", pushDistance: 2 },
        ]);
    });

    it("ignore les autres effets et les distances nulles (aucune invention)", () => {
        expect(pushPullEffectsFromDofusDb([{ effectId: 91, diceNum: 30 }])).toEqual([]);
        expect(pushPullEffectsFromDofusDb([{ effectId: 5, diceNum: 0 }])).toEqual([]);
        expect(pushPullEffectsFromDofusDb(null)).toEqual([]);
    });
});

describe("glyphes & pièges — identifiés, jamais chiffrés au hasard", () => {
    it("classe un glyphe comme glyphe, même s'il retire des PA", () => {
        const effects = classifySpellEffects(["Glyphe : retire 1 PA aux cibles dans la zone"]);
        expect(effects.map((e) => e.kind)).toContain("glyph");
    });

    it("classe un piège comme piège", () => {
        const [effect] = classifySpellEffects(["Pose un piège sur la case visée"]);
        expect(effect.kind).toBe("trap");
    });

    it("ne confond pas un sort de dégâts classique avec un glyphe", () => {
        const kinds = classifySpellEffects([damageLine.label]).map((e) => e.kind);
        expect(kinds).not.toContain("glyph");
        expect(kinds).not.toContain("trap");
    });
});
