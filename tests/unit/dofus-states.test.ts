/**
 * États de sorts du client Unity : les effets ne doivent plus afficher « État 7205 ».
 *
 * Source : `public/game-data/spell-states.json` (noms FR du bundle client
 * `data_assets_spellstatesdataroot.asset.bundle`) + `unity-bestiary.json`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolveDofusStateLabels, resolveDofusStateLabelsDeep } from "@/lib/dofus-states";
import { getLocalMonsterFiche } from "@/lib/monster-stats-core";

const states = JSON.parse(readFileSync("public/game-data/spell-states.json", "utf8")) as Record<string, string>;
const unityRaw = readFileSync("public/game-data/unity-bestiary.json", "utf8");

describe("dofus-states — noms d'états du client", () => {
    it("résout les états de Zuhul et des sorts 3.8", () => {
        expect(resolveDofusStateLabels("État 7205 - 1 tour")).toBe("État Bourrasque Émeraude - 1 tour");
        expect(resolveDofusStateLabels("État 7213 - 1 tour")).toBe("État Boue Ocre - 1 tour");
        expect(resolveDofusStateLabels("État 7399 - 2 tours")).toBe("État Protection Ivoire - 2 tours");
        expect(resolveDofusStateLabels("État 97 - 2 tours")).toBe("État Indéplaçable - 2 tours");
    });

    it("ne touche pas un texte sans état ni un id inconnu", () => {
        expect(resolveDofusStateLabels("15 à 18 dommages Eau")).toBe("15 à 18 dommages Eau");
        expect(resolveDofusStateLabels("État 999999 - 1 tour")).toBe("État 999999 - 1 tour");
        expect(resolveDofusStateLabels(null)).toBe("");
    });

    it("résout les états dans tout un payload imbriqué", () => {
        const out = resolveDofusStateLabelsDeep({
            passive: { description: "Applique État 7205." },
            spells: [{ effects: ["État 7213 - 1 tour"], criticalEffects: [] }],
        });
        expect(out.passive.description).toBe("Applique État Bourrasque Émeraude.");
        expect(out.spells[0].effects).toEqual(["État Boue Ocre - 1 tour"]);
    });

    it("chaque état référencé par le bestiaire Unity a un nom dans spell-states.json", () => {
        const ids = new Set<string>();
        for (const match of unityRaw.matchAll(/État\s+(\d+)/g)) ids.add(match[1]);
        expect(ids.size).toBeGreaterThan(300);
        const missing = [...ids].filter((id) => !states[id]);
        expect(missing).toEqual([]);
        expect(states["7205"]).toBe("Bourrasque Émeraude");
        expect(states["7213"]).toBe("Boue Ocre");
        expect(states["7399"]).toBe("Protection Ivoire");
    });

    it("la fiche Zuhul ne contient plus aucun état chiffré", async () => {
        const fiche = await getLocalMonsterFiche(8427);
        expect(fiche).not.toBeNull();
        expect(JSON.stringify(fiche!.data)).not.toMatch(/État \d+/);
        const typhon = (fiche!.data.spells as any[]).find((s) => s.name === "Typhon");
        expect(typhon.effects).toContain("État Bourrasque Émeraude - 1 tour");
        expect(typhon.effects).toContain("État Indéplaçable - 2 tours");
        const asphyxie = (fiche!.data.spells as any[]).find((s) => s.name === "Asphyxie");
        expect(asphyxie.effects).toContain("État Boue Ocre - 1 tour");
    });
});
