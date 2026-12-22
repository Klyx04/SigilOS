import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    defaultRaidCoopState,
    jardinsEnigmaPatchSchema,
    mergeRaidCoopState,
    raidCoopPatchSchema,
} from "@/lib/raid-live";
import { sanitizeJardinsEnigmaState } from "@/lib/raid-overlay-ui";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Lot 7a — état coopératif partagé des 4 énigmes du Jardin", () => {
    it("fournit un état d'énigmes sain par défaut dans le state coop", () => {
        const state = defaultRaidCoopState();
        expect(state.jardinEnigma).toEqual(sanitizeJardinsEnigmaState(null));
        expect(state.jardinEnigma.selectedColor).toBe("orange");
        expect(state.jardinEnigma.objetsSlots.I).toEqual([null, null]);
    });

    it("accepte un patch partiel borné des énigmes et rejette les valeurs invalides", () => {
        const valid = raidCoopPatchSchema.safeParse({
            eventId: "cltest123456",
            jardinEnigma: {
                selectedColor: "bleu",
                piecesPos: { "tour-blanche": "A1" },
                activeDirection: "droite",
            },
        });
        expect(valid.success).toBe(true);

        expect(jardinsEnigmaPatchSchema.safeParse({ activeDirection: "nord" }).success).toBe(false);
        expect(jardinsEnigmaPatchSchema.safeParse({ selectedColor: "x".repeat(40) }).success).toBe(false);
        expect(
            jardinsEnigmaPatchSchema.safeParse({
                piecesPos: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`p${i}`, "A1"])),
            }).success
        ).toBe(false);
        expect(jardinsEnigmaPatchSchema.safeParse({ inconnu: true }).success).toBe(false);
    });

    it("fusionne un patch d'énigmes sans écraser les autres champs ni les autres solveurs", () => {
        const base = defaultRaidCoopState();
        const current = {
            ...base,
            jardinHp: 12,
            jardinEnigma: {
                ...base.jardinEnigma,
                boatsMap1: { A1: true },
                fleursPerRomain: { I: 1, II: null, III: null, IV: null },
            },
        };
        const next = mergeRaidCoopState(current, {
            jardinEnigma: { selectedColor: "rouge", piecesPos: { "fou-noir": "B2" } },
        });
        expect(next.jardinHp).toBe(12);
        expect(next.jardinEnigma.selectedColor).toBe("rouge");
        expect(next.jardinEnigma.piecesPos).toEqual({ "fou-noir": "B2" });
        expect(next.jardinEnigma.boatsMap1).toEqual({ A1: true });
        expect(next.jardinEnigma.fleursPerRomain.I).toBe(1);
    });

    it("sanitize un état d'énigmes corrompu venu de Redis sans casser le reste du state", () => {
        const base = defaultRaidCoopState();
        const corrupted = {
            ...base,
            jardinHp: 7,
            jardinEnigma: {
                ...base.jardinEnigma,
                piecesPos: { "tour-blanche": "Z99" },
                selectedColor: "violet",
                activeDirection: "nord",
                boatsMap1: { A1: true, Z9: true },
            } as never,
        };
        const next = mergeRaidCoopState(corrupted, {});
        expect(next.jardinHp).toBe(7);
        expect(next.jardinEnigma.piecesPos).toEqual({});
        expect(next.jardinEnigma.selectedColor).toBe("orange");
        expect(next.jardinEnigma.activeDirection).toBe("haut");
        expect(next.jardinEnigma.boatsMap1).toEqual({ A1: true });
    });

    it("branche le tracker d'énigmes sur l'état coopératif en session live uniquement", () => {
        const client = read("src/components/raid-overlay/RaidOverlayClient.tsx");
        const tracker = read("src/components/raid-overlay/JardinsEnigmaTracker.tsx");

        expect(tracker).toContain("syncedState?: JardinsEnigmaState | null;");
        expect(tracker).toContain("onSyncedStateChange?: (next: JardinsEnigmaState) => void;");
        expect(tracker).toContain("sanitizeJardinsEnigmaState");
        expect(tracker).toContain("ENIGMA_STORAGE_KEY");
        expect(tracker).toContain("window.localStorage.setItem(ENIGMA_STORAGE_KEY");

        expect(client).toContain("coopState.jardinEnigma");
        expect(client).toContain("onSyncedStateChange");
        expect(client).toContain("jardinEnigma: next");
        expect(client).toContain("syncedState={liveEventId && coopState ? coopState.jardinEnigma : null}");
    });
});

describe("Lot 7a — suppression de l'espace vide en bas de l'overlay", () => {
    const client = read("src/components/raid-overlay/RaidOverlayClient.tsx");
    const page = read("src/app/overlay/raid/[slug]/page.tsx");

    it("ancre le pied de l'étape en bas de la carte (carte flex-col, footer mt-auto)", () => {
        expect(client).toContain("rounded-md border border-border-strong bg-surface p-3 flex flex-col gap-3");
        expect(client).toContain("pt-2 mt-auto border-t border-border flex items-center justify-between gap-2 flex-wrap");
    });

    it("étire le dernier panneau des vues avec sous-navigation et remplace 100vh par dvh", () => {
        expect(client).toContain("[&>*:last-child]:flex-1");
        expect(client).not.toContain("only-child");
        expect(client).not.toContain("min-h-screen");
        expect(client).toContain("min-h-dvh");
        expect(page).toContain("h-dvh w-full");
        expect(page).not.toContain("w-screen h-screen");
    });
});
