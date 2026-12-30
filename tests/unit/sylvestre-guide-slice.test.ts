import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
    SYLVESTRE_ALIGNMENT_CITIES,
    SYLVESTRE_ALIGNMENT_ORDERS,
    SYLVESTRE_ALIGNMENT_STAGES,
    SYLVESTRE_CHAPTERS,
    SYLVESTRE_CHAIN_LAYERS,
    SYLVESTRE_COUNTS,
    SYLVESTRE_DOFUS_GALLERY,
    SYLVESTRE_ORDERS,
    SYLVESTRE_STEPS,
    SYLVESTRE_TIME_SAVERS,
    SYLVESTRE_TRAPS,
    getSylvestreStepsForChapter,
} from "@/lib/sylvestre-guide";

const ROOT = path.resolve(__dirname, "../..");

const EXPECTED_KEYS = [
    "intro",
    "incarnam",
    "astrub",
    "prereq_prim",
    "prereq_ivoire_ebene",
    "align1",
    "emeraude",
    "pourpre",
    "align2",
    "turquoise",
    "align3",
    "ebene",
    "align4",
    "ordres",
    "ivoire",
    "ocre",
    "quatre_six",
    "frigost",
    "pandala",
    "silvosse_debut",
    "elio_resonance",
    "elio_ravages",
    "archipel",
    "elio_cavaliers",
    "elio_guerre",
    "six_six",
    "sylvestre",
    "apres_sylvestre",
];

describe("Guide Sylvestre — données du guide complet", () => {
    it("expose les 6 parties avec leur question et des visuels locaux existants", () => {
        expect(SYLVESTRE_CHAPTERS).toHaveLength(6);
        expect(SYLVESTRE_CHAPTERS.map((chapter) => chapter.id)).toEqual([
            "depart",
            "primordiaux-1",
            "primordiaux-2",
            "prerequis",
            "eliocalypse",
            "sylvestre",
        ]);
        for (const chapter of SYLVESTRE_CHAPTERS) {
            expect(chapter.question.endsWith("?"), chapter.id).toBe(true);
            expect(chapter.summary.length, chapter.id).toBeGreaterThan(20);
            expect(["emeraude", "cauchemar", "ocre"]).toContain(chapter.theme);
            expect(getSylvestreStepsForChapter(chapter.id).length, chapter.id).toBeGreaterThan(0);
            for (const icon of chapter.icons) {
                expect(icon.alt.length, icon.src).toBeGreaterThan(3);
                expect(existsSync(path.join(ROOT, "public", icon.src)), icon.src).toBe(true);
            }
        }
    });

    it("couvre les 28 étapes dans l'ordre, avec numérotation 1..28 et partie valide", () => {
        expect(SYLVESTRE_STEPS).toHaveLength(28);
        expect(SYLVESTRE_STEPS.map((step) => step.key)).toEqual(EXPECTED_KEYS);
        expect(SYLVESTRE_STEPS.map((step) => step.number)).toEqual(
            Array.from({ length: 28 }, (_, index) => index + 1),
        );
        const chapterIds = new Set(SYLVESTRE_CHAPTERS.map((chapter) => chapter.id));
        for (const step of SYLVESTRE_STEPS) {
            expect(step.id, step.key).toBe(step.key);
            expect(chapterIds.has(step.chapterId), step.key).toBe(true);
            expect(step.title.length, step.key).toBeGreaterThan(3);
            expect(step.summary.length, step.key).toBeGreaterThan(25);
            expect(step.why.length, step.key).toBeGreaterThan(60);
            expect(step.unlocks.length, step.key).toBeGreaterThan(25);
            expect(step.points.length, step.key).toBeGreaterThanOrEqual(3);
            expect(step.prepare.length, step.key).toBeGreaterThanOrEqual(2);
            expect(step.trap.length, step.key).toBeGreaterThan(20);
            expect(step.rushHref).toBe("/guides/rush-sylvestre");
            if (step.iconSrc) {
                expect(existsSync(path.join(ROOT, "public", step.iconSrc)), step.iconSrc).toBe(true);
            }
            // Illustration systématique : chaque étape a son visuel local et son texte alternatif.
            expect(step.imageSrc, step.key).toBeTruthy();
            expect(step.imageAlt?.length ?? 0, step.key).toBeGreaterThan(10);
            expect(existsSync(path.join(ROOT, "public", step.imageSrc ?? "")), step.key).toBe(true);
            // Les séries d'alignement partagent le même pictogramme pour rester cohérentes.
            if (step.status === "alignement" && step.key !== "ordres") {
                expect(step.iconSrc, step.key).toBe("/assets/dofus/modules/alignment.png");
            }
        }
        expect(SYLVESTRE_STEPS.every((step) => Boolean(step.imageSrc))).toBe(true);
    });

    it("présente tous les Dofus de la route avec des icônes locales existantes", () => {
        expect(SYLVESTRE_DOFUS_GALLERY.length).toBeGreaterThanOrEqual(12);
        expect(SYLVESTRE_DOFUS_GALLERY.filter((dofus) => dofus.role === "Primordial")).toHaveLength(6);
        expect(SYLVESTRE_DOFUS_GALLERY.map((dofus) => dofus.name)).toEqual(
            expect.arrayContaining([
                "Dofus Sylvestre",
                "Dofus Argenté",
                "Dofus des Veilleurs",
                "Dofus Cauchemar",
                "Dofus Domakuro",
                "Dofus Dorigami",
                "Dofus Tacheté",
            ]),
        );
        for (const dofus of SYLVESTRE_DOFUS_GALLERY) {
            expect(dofus.note.length, dofus.id).toBeGreaterThan(20);
            expect(existsSync(path.join(ROOT, "public", dofus.iconSrc)), dofus.iconSrc).toBe(true);
        }
    });

    it("construit le schéma explicatif en 3 étages (primordiaux, verrous, final)", () => {
        expect(SYLVESTRE_CHAIN_LAYERS).toHaveLength(3);
        expect(SYLVESTRE_CHAIN_LAYERS[0].items).toHaveLength(6);
        expect(SYLVESTRE_CHAIN_LAYERS[1].items.map((item) => item.label)).toEqual(
            expect.arrayContaining(["Dom de Pin", "Dofus Cauchemar", "Dofus Argenté (objet)"]),
        );
        for (const layer of SYLVESTRE_CHAIN_LAYERS) {
            expect(layer.explanation.length, layer.id).toBeGreaterThan(60);
            for (const item of layer.items) {
                expect(item.detail.length, item.label).toBeGreaterThan(20);
                expect(item.iconSrc, item.label).toBeTruthy();
                expect(existsSync(path.join(ROOT, "public", item.iconSrc ?? "")), item.iconSrc).toBe(true);
            }
        }
    });

    it("explique les pièges avec des images locales et sans identifiants de quête bruts", () => {
        expect(SYLVESTRE_TRAPS.map((trap) => trap.id)).toEqual(
            expect.arrayContaining(["pixel", "silence", "meno", "wabbits"]),
        );
        for (const trap of SYLVESTRE_TRAPS) {
            expect(trap.consequence.length, trap.id).toBeGreaterThan(50);
            expect(trap.avoid.length, trap.id).toBeGreaterThan(30);
            expect(existsSync(path.join(ROOT, "public", trap.iconSrc)), trap.iconSrc).toBe(true);
        }
        expect(SYLVESTRE_TRAPS.find((trap) => trap.id === "silence")?.consequence).toContain("L'avis de la mort");
        expect(SYLVESTRE_TIME_SAVERS.map((item) => item.id)).toEqual(["argente", "veilleurs", "vermeils"]);
        for (const item of SYLVESTRE_TIME_SAVERS) {
            expect(item.reality.length, item.id).toBeGreaterThan(40);
            expect(existsSync(path.join(ROOT, "public", item.iconSrc)), item.iconSrc).toBe(true);
        }
        // Les identifiants de quête (2051, 2136, 1484…) ne doivent jamais apparaître tels quels.
        const publicText = JSON.stringify([
            SYLVESTRE_CHAPTERS,
            SYLVESTRE_STEPS,
            SYLVESTRE_DOFUS_GALLERY,
            SYLVESTRE_CHAIN_LAYERS,
            SYLVESTRE_TRAPS,
            SYLVESTRE_TIME_SAVERS,
            SYLVESTRE_ALIGNMENT_CITIES,
            SYLVESTRE_ALIGNMENT_STAGES,
            SYLVESTRE_ORDERS,
        ]);
        expect(publicText).not.toMatch(/\b(2051|2136|1484|1485|1486|1487|1516)\b/);
        // Langage joueur : aucun jargon de la trame interne ni compteur de séquences.
        expect(publicText).not.toMatch(/522|la trame|Rush|route/);
    });

    it("modélise l'alignement : 2 Cités, 3 Ordres chacune, 5 paliers et 4 temps", () => {
        expect(SYLVESTRE_ALIGNMENT_CITIES.map((city) => city.id)).toEqual(["bonta", "brakmar"]);
        expect(SYLVESTRE_ALIGNMENT_ORDERS).toEqual(["20", "40", "60", "80", "100"]);
        expect(SYLVESTRE_ALIGNMENT_STAGES.map((stage) => stage.step)).toEqual(["1/4", "2/4", "3/4", "4/4"]);
        expect(SYLVESTRE_ORDERS).toHaveLength(6);
        expect(SYLVESTRE_ORDERS.filter((order) => order.city === "bonta")).toHaveLength(3);
        expect(SYLVESTRE_ORDERS.filter((order) => order.city === "brakmar")).toHaveLength(3);
        for (const city of SYLVESTRE_ALIGNMENT_CITIES) {
            expect(city.series.length, city.id).toBeGreaterThan(10);
        }
        for (const order of SYLVESTRE_ORDERS) {
            expect(order.name.length, order.id).toBeGreaterThan(3);
            expect(order.focus.length, order.id).toBeGreaterThan(5);
            expect(order.note.length, order.id).toBeGreaterThan(20);
            expect(existsSync(path.join(ROOT, "public", order.iconSrc)), order.iconSrc).toBe(true);
        }
        for (const stage of SYLVESTRE_ALIGNMENT_STAGES) {
            expect(existsSync(path.join(ROOT, "public", stage.iconSrc)), stage.iconSrc).toBe(true);
        }
        // Les anciennes illustrations IA de ville ne doivent jamais être référencées.
        const allPaths = JSON.stringify([
            SYLVESTRE_STEPS,
            SYLVESTRE_DOFUS_GALLERY,
            SYLVESTRE_CHAIN_LAYERS,
            SYLVESTRE_TRAPS,
            SYLVESTRE_TIME_SAVERS,
            SYLVESTRE_ORDERS,
            SYLVESTRE_ALIGNMENT_CITIES,
            SYLVESTRE_ALIGNMENT_STAGES,
        ]);
        expect(allPaths).not.toMatch(/\/ordres\/(bonta|brakmar|neutre)\.png/);
        // Le schéma d'un autre site (non original SigilOS) ne doit plus être utilisé.
        expect(allPaths).not.toContain("dfs35-dompin-prerequis");
    });

    it("termine sur le Dofus de la Source (3.8) et le lien de prérequis annoncé pour son évolution", () => {
        const last = SYLVESTRE_STEPS[SYLVESTRE_STEPS.length - 1];
        expect(last.key).toBe("apres_sylvestre");
        expect(last.status).toBe("final");
        const text = JSON.stringify(last);
        expect(text).toContain("Dofus de la Source");
        expect(text).toContain("Le héraut des siècles");
        expect(text).toContain("8 décembre 2026");
        expect(text).toContain("Dofus Sylvestre");
        expect(last.iconSrc).toBe("/module-dofus/Dofus_Source.png");
        // Les deux blocs génériques « faire le point » / « la suite du jeu » sont supprimés.
        expect(SYLVESTRE_STEPS.map((step) => step.key)).not.toEqual(
            expect.arrayContaining(["fin_rush", "ensuite"]),
        );
        expect(SYLVESTRE_DOFUS_GALLERY.find((dofus) => dofus.id === "source")?.name).toBe(
            "Dofus de la Source",
        );
    });

    it("affiche les compteurs du guide (6 parties, 28 étapes)", () => {
        expect(SYLVESTRE_COUNTS).toEqual({ chapters: 6, steps: 28 });
        expect(SYLVESTRE_CHAPTERS.map((chapter) => chapter.kicker)).toEqual([
            "Partie 1",
            "Partie 2",
            "Partie 3",
            "Partie 4",
            "Partie 5",
            "Partie 6",
        ]);
    });

    it("relie le guide depuis l'index /guides sous forme de tuile standard de la grille", () => {
        const indexPage = readFileSync(path.join(ROOT, "src/app/guides/page.tsx"), "utf8");
        expect(indexPage).toContain('href="/guides/obtenir-dofus-sylvestre"');
        expect(indexPage).toContain("/module-dofus/Dofus_Sylvestre.png");
        expect(indexPage).toContain("Dofus Sylvestre : comment l'obtenir");
        expect(indexPage).toContain("28 étapes expliquées");
        // Une seule carte dans la grille (pas de bloc vedette empilé au-dessus de Rush).
        expect(indexPage.match(/href="\/guides\/obtenir-dofus-sylvestre"/g)).toHaveLength(1);
        expect(indexPage).toMatch(/<ul[\s\S]*href="\/guides\/obtenir-dofus-sylvestre"[\s\S]*guides\.map/);
    });
});
