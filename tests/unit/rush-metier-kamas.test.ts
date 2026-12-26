import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getJob } from "@/lib/dofus-assets";
import { normalizeMetiers, resolveMetierJob } from "@/lib/metiers";
import { parsePenseBeteMetier } from "@/lib/rush-pense-bete";
import { KAMAS_ICON_PATH, resolveItemImage } from "@/lib/rush-guide-utils";

const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

describe("métiers — casse, accents et libellé éditorial", () => {
    it("getJob reconnaît Éleveur sans accent ni casse", () => {
        expect(getJob("ELEVEUR")?.id).toBe("eleveur");
        expect(getJob("éleveur")?.name).toBe("Éleveur");
    });

    it("resolveMetierJob extrait le métier d'un libellé éditorial", () => {
        expect(resolveMetierJob("Éleveur · Être Éleveur 20")?.id).toBe("eleveur");
        expect(resolveMetierJob("Paysan 200")?.id).toBe("paysan");
        expect(resolveMetierJob("ELEVEUR")?.id).toBe("eleveur");
        expect(resolveMetierJob("Inconnu 20")).toBeNull();
    });

    it("parsePenseBeteMetier résout Éleveur · Être Éleveur 20", () => {
        const parsed = parsePenseBeteMetier("Éleveur · Être Éleveur 20");
        expect(parsed.name).toBe("Éleveur");
        expect(parsed.level).toBe(20);
        expect(parsed.jobId).toBe("eleveur");
    });

    it("un profil avec le métier déclaré en ancien format majuscule est reconnu", () => {
        const entries = normalizeMetiers(["ELEVEUR"]);
        expect(entries[0]).toMatchObject({ id: "eleveur", name: "Éleveur" });
    });

    it("normalizeMetiers résout aussi un ancien libellé éditorial stocké dans le profil", () => {
        const entries = normalizeMetiers([
            { name: "Éleveur · Être Éleveur 20", level: 20 },
        ]);
        expect(entries[0]).toEqual({ id: "eleveur", name: "Éleveur", level: 20 });
    });

    it("l'action membres résout le métier via resolveMetierJob (pas getJob brut)", () => {
        const action = read("src/server/actions/rush-metier-actions.ts");
        expect(action).toContain("resolveMetierJob(metierName)");
        expect(action).not.toContain("const job = getJob(metierName)");
    });
});

describe("icône Kamas — ressource du Rush", () => {
    it("résout l'icône Kamas officielle quand le nom est fourni", () => {
        expect(resolveItemImage("10000000001", null, "Kamas")).toBe(KAMAS_ICON_PATH);
        expect(resolveItemImage(10000000001, undefined, "Kamas")).toBe(KAMAS_ICON_PATH);
    });

    it("ne fabrique toujours pas d'URL pour le marqueur sans nom", () => {
        expect(resolveItemImage("10000000001")).toBe("");
        expect(resolveItemImage(10000000001, "https://cdn.example/kamas.png")).toBe(
            "https://cdn.example/kamas.png",
        );
    });

    it("l'agrégation des ressources transmet le nom au résolveur d'icône", () => {
        const overlay = read(
            "src/app/overlay/guide/[guildId]/[slug]/components/overlay-utils.ts",
        );
        expect(overlay).toContain("resolveItemImage(tag.id, tag.imageUrl, tag.name)");
    });
});
