import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    chestRouteIdForStep,
    enigmaTabForJardinStep,
    matchesAutowinRule,
    normalizeDoneSteps,
    sanitizeJardinsEnigmaState,
    toggleStepDone,
} from "@/lib/raid-overlay-ui";
import { RAIDS_DATA, RAIDS_DATA_EN } from "@/lib/raid-overlay-data";
import { useRaidOverlayStore } from "@/store/raid-overlay-store";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Lot 6 — règles pures de la trame linéaire des overlays raid", () => {
    it("mappe les Ailes 1 à 4 du Jardin Éternel vers le bon solveur d'énigme", () => {
        expect(enigmaTabForJardinStep("sanctuaire-step-1")).toBe("bateaux");
        expect(enigmaTabForJardinStep("sanctuaire-step-2")).toBe("echecs");
        expect(enigmaTabForJardinStep("sanctuaire-step-3")).toBe("objets");
        expect(enigmaTabForJardinStep("sanctuaire-step-4")).toBe("statues");
        expect(enigmaTabForJardinStep("sanctuaire-guardians")).toBeNull();
        expect(enigmaTabForJardinStep(undefined)).toBeNull();
    });

    it("propose le raccourci Trajet Coffre 10k uniquement en -4 et Coffre 10k du Gigalodon", () => {
        expect(chestRouteIdForStep("gigalodon", "step-4")).toBe("remontee-execrabe");
        expect(chestRouteIdForStep("gigalodon", "step-5")).toBe("remontee-execrabe");
        expect(chestRouteIdForStep("gigalodon", "step-7")).toBeNull();
        expect(chestRouteIdForStep("jardin-eternel", "sanctuaire-step-1")).toBeNull();
    });

    it("normalise et coche/décoche les étapes sans doublon ni hors-borne", () => {
        expect(normalizeDoneSteps(["2", 5, 2, -1, 99, 3.5])).toEqual([2, 5]);
        expect(toggleStepDone([1, 3], 2)).toEqual([1, 2, 3]);
        expect(toggleStepDone([1, 2, 3], 2)).toEqual([1, 3]);
        expect(toggleStepDone([1], 2, 2)).toEqual([1]);
    });

    it("distingue les classes citées par DofusNoobs des alternatives viables (Gigalodon FR + EN)", () => {
        for (const raid of [RAIDS_DATA.gigalodon, RAIDS_DATA_EN.gigalodon]) {
            const classes = raid.burstOpti?.classes ?? [];
            const cited = classes.filter((c) => /dofusnoobs/i.test(c.category)).map((c) => c.classId);
            const alternatives = classes.filter((c) => !/dofusnoobs/i.test(c.category)).map((c) => c.classId);
            expect(cited.sort()).toEqual(["eliotrope", "huppermage", "iop", "ouginak", "pandawa", "sram", "zobal"]);
            expect(alternatives.sort()).toEqual(["cra", "ecaflip", "enutrof", "forgelance", "sacrieur"]);
        }
    });

    it("sélectionne les règles Autowin / Ret PM sur les données FR et EN réelles", () => {
        for (const raid of [RAIDS_DATA["jardin-eternel"], RAIDS_DATA_EN["jardin-eternel"]]) {
            const step7 = raid.steps.find((s) => s.id === "sanctuaire-step-7")!;
            const matched = (raid.burstOpti?.rules ?? []).filter(matchesAutowinRule);
            expect(step7).toBeDefined();
            expect(matched.length).toBeGreaterThanOrEqual(3);
            expect(matched[0]).toMatch(/autowin/i);
        }
    });

    it("valide l'état persisté des 4 solveurs du Jardin (corruption → défauts, jamais de crash)", () => {
        const fallback = sanitizeJardinsEnigmaState(null);
        expect(fallback.selectedColor).toBe("orange");
        expect(fallback.activeDirection).toBe("haut");
        expect(fallback.objetsSlots.I).toEqual([null, null]);

        const clean = sanitizeJardinsEnigmaState({
            piecesPos: { "tour-blanche": "A1", "fou-noir": "Z99" },
            objetsSlots: { I: ["crayon", "inconnu"], II: "bad" },
            fleursPerRomain: { I: 1, II: 4 },
            selectedColor: "violet",
            boatsMap1: { A1: true, Z9: true, B2: "yes" },
            statueSelected: "statue3",
            activeDirection: "nord",
        });
        expect(clean.piecesPos).toEqual({ "tour-blanche": "A1" });
        expect(clean.objetsSlots.I).toEqual(["crayon", null]);
        expect(clean.objetsSlots.II).toEqual([null, null]);
        expect(clean.fleursPerRomain).toEqual({ I: 1, II: null, III: null, IV: null });
        expect(clean.selectedColor).toBe("orange");
        expect(clean.boatsMap1).toEqual({ A1: true });
        expect(clean.statueSelected).toBe("statue3");
        expect(clean.activeDirection).toBe("haut");
    });

    it("persiste le minuteur lumière solo dans le store (fail-soft, borné, hydratation sans window)", () => {
        const store = useRaidOverlayStore.getState();
        store.setLightStartedAtMs(1_700_000_000_000);
        expect(useRaidOverlayStore.getState().lightStartedAtMs).toBe(1_700_000_000_000);
        store.setLightStartedAtMs(Number.NaN);
        expect(useRaidOverlayStore.getState().lightStartedAtMs).toBeNull();
        // hydrate() sans window retombe sur les valeurs par défaut (zéro mismatch SSR)
        store.setJardinHp(5);
        store.setPinceHolder("Test");
        store.hydrate();
        expect(useRaidOverlayStore.getState().jardinHp).toBe(20);
        expect(useRaidOverlayStore.getState().pinceHolder).toBe("");
    });
});

describe("Lot 6 — DA Gouache, trame linéaire et coop temps réel des overlays raid", () => {
    const client = read("src/components/raid-overlay/RaidOverlayClient.tsx");
    const tracker = read("src/components/raid-overlay/JardinsEnigmaTracker.tsx");

    it("habille RaidOverlayClient en DA Gouache Wakfu (data-quality='low', block par raid, zéro fond hex en dur)", () => {
        expect(client).toContain('data-da="wakfu"');
        expect(client).toContain('data-quality="low"');
        expect(client).toContain('data-block={raidBlock}');
        expect(client).not.toMatch(/bg-\[#0e1015\]|bg-\[#0a0b0e\]|bg-\[#121319\]|bg-\[#12141c\]|bg-\[#14161d\]|bg-\[#16181f\]|bg-\[#0b0d12\]/);
    });

    it("n'a plus aucune couleur de palette en dur dans les deux composants (tokens DA / sémantiques uniquement)", () => {
        const palette = /(?:text|bg|border|decoration)-(?:white|black|zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d+)?(?:\/[\d.]+)?|(?:bg|text|border)-\[#[0-9a-fA-F]{3,8}\]/;
        for (const source of [client, tracker]) {
            expect(source).not.toMatch(palette);
            expect(source).not.toContain("backdrop-blur");
            expect(source).not.toContain("font-black");
        }
        expect(client).not.toMatch(/bg-black/);
        expect(tracker).toContain("#10b981");
    });

    it("simplifie la navigation principale en 3 onglets (Trame, Équipe, Rappel) avec indicateur Étape X/Y", () => {
        expect(client).toMatch(/Trame|Run/);
        expect(client).toMatch(/Équipe|Squad/);
        expect(client).toMatch(/Rappel|Ref/);
        expect(client).toContain("activeStepIdx + 1}/{raid.steps.length}");
        expect(client).not.toContain('mainView === "enigmes"');
        expect(client).not.toContain('mainView === "statues"');
    });

    it("replie les images par défaut et utilise object-contain quand ouvertes", () => {
        expect(client).toMatch(/const \[imageCollapsed, setImageCollapsed\] = useState\(true\)/);
        expect(client).not.toContain("h-20 object-cover");
        expect(client).toContain("object-contain");
    });

    it("branche liveAlertLevelForRaid, getRaidCoopState, updateRaidCoopState et les outils 20 PV / Porte-pince", () => {
        expect(client).toContain("liveAlertLevelForRaid");
        expect(client).toContain("getRaidCoopState");
        expect(client).toContain("updateRaidCoopState");
        expect(client).toContain("setRaidLiveStep");
        expect(client).toContain("jardinHp");
        expect(client).toContain("pinceHolder");
        expect(client).toContain("lightStartedAtMs");
    });

    it("ajoute la trame cochable, le raccourci Coffre 10k et l'Autowin du Sommet, sans présupposé de compo", () => {
        expect(client).toContain("handleToggleStepDone");
        expect(client).toContain("Marquer terminée");
        expect(client).not.toContain("Tableau noir");
        expect(client).toContain("chestRouteIdForStep");
        expect(client).toContain("Trajet Coffre 10k");
        expect(client).toContain("Stratégie Autowin — Ret PM");
        expect(client).toContain("Suggestions indicatives");
        expect(client).toContain("setRaidLiveStep");
    });

    it("illustre les étapes (vignette boss/salle, icônes PV/PM, vignettes secondaires) et replie les pavés", () => {
        expect(client).toContain("/api/assets-dofus/monsters/");
        expect(client).toContain("/assets/dofus/stats/pv.png");
        expect(client).toContain("/assets/dofus/stats/pm.png");
        expect(client).toContain("secondaryImages?.map");
        expect(client).toContain("group-open:rotate-180");
        expect(client).toContain("Détails des sorts & ordre d'initiative");
    });

    it("affiche JardinsEnigmaTracker in-place dans les Ailes 1 à 4 de Jardin Éternel", () => {
        expect(client).toContain("enigmaTabForJardinStep");
        expect(client).toContain("defaultTab={inlineEnigmaTab}");
        expect(client).toContain("<JardinsEnigmaTracker");
    });

    it("persiste l'état des 4 solveurs de JardinsEnigmaTracker en localStorage et supporte defaultTab", () => {
        expect(tracker).toContain("localStorage");
        expect(tracker).toContain("defaultTab");
        // Respecte le verrou raid-overlay-travel.test.ts : zéro emerald-\d, #10b981 jeu conservé
        expect(tracker).not.toMatch(/emerald-\d/);
        expect(tracker).toContain("#10b981");
    });
});
