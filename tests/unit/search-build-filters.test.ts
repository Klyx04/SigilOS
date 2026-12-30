/**
 * Filtres purs de recherche de builds (`src/lib/search/build-filters.ts`).
 *
 * Fixtures calquées sur `DofusbookPreviewData` réel (`src/lib/dofusbook-utils.ts`) :
 * `elements` fo/in/ch/ag, `stats` pa/pm, `level`, `damages` (% Do élément).
 */
import { describe, expect, it } from "vitest";
import type { DofusbookPreviewData } from "@/lib/dofusbook-utils";
import type { SearchFilters, SearchIntent } from "@/lib/search/contract";
import {
    ELEMENT_STAT_KEY,
    HIGH_PA_THRESHOLD,
    HIGH_PM_THRESHOLD,
    LEVEL_TOLERANCE,
    extractBuildCriteria,
    extractBuildKeyStats,
    getBuildClassInfo,
    getBuildElementProfile,
    matchBuild,
    parseBuildPreview,
    rankBuilds,
    resolveBuildClassId,
    scoreBuild,
    type BuildCandidate,
} from "@/lib/search/build-filters";

type PreviewOverrides = {
    level?: number;
    classId?: number;
    className?: string;
    pa?: number;
    pm?: number;
    fo?: number;
    in?: number;
    ch?: number;
    ag?: number;
    doEau?: number;
    doFeu?: number;
};

function makePreview(overrides: PreviewOverrides = {}): DofusbookPreviewData {
    return {
        v: 2,
        id: 22329554,
        name: "Build test",
        level: overrides.level ?? 200,
        className: overrides.className ?? "Iop",
        classId: overrides.classId ?? 8,
        stats: {
            pa: overrides.pa ?? 8,
            pm: overrides.pm ?? 4,
            po: 2,
            vit: 4050,
            ini: 1883,
            pp: 100,
            cc: 0,
            invo: 1,
            so: 0,
        },
        elements: {
            fo: overrides.fo ?? 0,
            in: overrides.in ?? 0,
            ch: overrides.ch ?? 0,
            ag: overrides.ag ?? 0,
            sa: 405,
            pu: 100,
        },
        resists: { neutre: 0, terre: 0, feu: 0, eau: 0, air: 0 },
        damages: {
            neutre: 0,
            terre: 0,
            feu: overrides.doFeu ?? 0,
            eau: overrides.doEau ?? 0,
            air: 0,
            general: 0,
            critique: 0,
            poussee: 0,
            armes: 0,
            sorts: 0,
            melee: 0,
            distance: 0,
        },
    };
}

function makeBuild(
    id: string,
    options: {
        name?: string;
        tags?: string[];
        classId?: string | null;
        preview?: PreviewOverrides | null;
        previewData?: unknown;
        votes?: number;
        author?: string | null;
    } = {},
): BuildCandidate {
    const previewData = "previewData" in options
        ? options.previewData
        : options.preview === null
            ? null
            : makePreview(options.preview ?? {});
    return {
        id,
        name: options.name ?? `Build ${id}`,
        tags: options.tags ?? [],
        classId: options.classId === undefined ? "8" : options.classId,
        previewData,
        votesCount: options.votes ?? 0,
        authorPseudo: options.author ?? "Membre",
    };
}

function makeIntent(rawQuery: string, filters: SearchFilters = {}): SearchIntent {
    return {
        rawQuery,
        normalizedQuery: rawQuery.toLowerCase(),
        domains: ["builds"],
        filters,
        confidence: 1,
    };
}

describe("mapping éléments Dofus et domination", () => {
    it("associe chaque élément Dofus à sa caractéristique Dofusbook réelle", () => {
        expect(ELEMENT_STAT_KEY).toEqual({ terre: "fo", feu: "in", eau: "ch", air: "ag" });
    });

    it("détecte l'élément dominant sur les quatre caractéristiques élémentaires", () => {
        const cases: Array<[("eau" | "feu" | "terre" | "air"), PreviewOverrides]> = [
            ["eau", { ch: 1323, fo: 185, in: 185, ag: 185 }],
            ["feu", { in: 900, fo: 100, ch: 100, ag: 100 }],
            ["terre", { fo: 800, in: 50, ch: 50, ag: 50 }],
            ["air", { ag: 700, fo: 50, in: 50, ch: 50 }],
        ];
        for (const [element, preview] of cases) {
            const build = makeBuild(`b-${element}`, { preview });
            const profile = getBuildElementProfile(build);
            expect(profile.source).toBe("preview");
            expect(profile.dominant).toEqual([element]);
            expect(profile.isMulti).toBe(false);
            expect(matchBuild(build, makeIntent(`stuff ${element}`, { elements: [element] }))).toBe(true);
        }
    });

    it("ne retient que les éléments au-dessus du seuil de domination (70 % du max)", () => {
        const build = makeBuild("b-terre", { preview: { fo: 700, in: 400, ch: 0, ag: 0 } });
        expect(getBuildElementProfile(build).dominant).toEqual(["terre"]);
        expect(matchBuild(build, makeIntent("stuff terre", { elements: ["terre"] }))).toBe(true);
        expect(matchBuild(build, makeIntent("stuff feu", { elements: ["feu"] }))).toBe(false);
        expect(matchBuild(build, makeIntent("stuff multi", { elements: ["multi"] }))).toBe(false);
    });

    it("marque multi un build à au moins deux éléments dominants", () => {
        const build = makeBuild("b-multi", { preview: { fo: 700, in: 700, ch: 600, ag: 500 } });
        const profile = getBuildElementProfile(build);
        expect(profile.isMulti).toBe(true);
        expect(profile.dominant).toHaveLength(4);
        expect(matchBuild(build, makeIntent("stuff multi", { elements: ["multi"] }))).toBe(true);
        expect(matchBuild(build, makeIntent("stuff eau", { elements: ["eau"] }))).toBe(true);
    });

    it("retombe proprement sur les tags quand previewData est absent ou sans élément", () => {
        const byTag = makeBuild("b-tag", { preview: null, tags: ["feu", "pvp"] });
        expect(getBuildElementProfile(byTag)).toMatchObject({ source: "tags", dominant: ["feu"], isMulti: false });
        expect(matchBuild(byTag, makeIntent("stuff feu", { elements: ["feu"] }))).toBe(true);
        expect(matchBuild(byTag, makeIntent("stuff eau", { elements: ["eau"] }))).toBe(false);

        const biTag = makeBuild("b-bi", { preview: null, tags: ["feueau"] });
        expect(getBuildElementProfile(biTag)).toMatchObject({ source: "tags", dominant: ["feu", "eau"], isMulti: true });
        expect(matchBuild(biTag, makeIntent("stuff eau", { elements: ["eau"] }))).toBe(true);
        expect(matchBuild(biTag, makeIntent("stuff multi", { elements: ["multi"] }))).toBe(true);

        const noData = makeBuild("b-null", { preview: null, tags: [] });
        expect(matchBuild(noData, makeIntent("stuff eau", { elements: ["eau"] }))).toBe(false);
        expect(matchBuild(noData, makeIntent("stuff"))).toBe(true);
    });

    it("lit une previewData invalide sans planter", () => {
        for (const invalid of [null, "texte", 42, [], { stats: "oops", elements: 3 }, { level: "abc" }]) {
            const parsed = parseBuildPreview(invalid);
            expect(parsed.level).toBeNull();
            expect(parsed.pa).toBeNull();
            const stats = extractBuildKeyStats(makeBuild("b-invalid", { previewData: invalid, classId: null }));
            expect(stats.pa).toBeNull();
            expect(stats.dominantElements).toEqual([]);
        }
    });
});

describe("normalisation des classes (classId réel Dofusbook)", () => {
    it("résout noms, accents, alias et fautes simples vers le classId stocké", () => {
        const cases: Array<[string, string]> = [
            ["Iop", "8"],
            ["iop", "8"],
            ["IOP", "8"],
            ["yop", "8"],
            ["Féca", "1"],
            ["feca", "1"],
            ["FECA", "1"],
            ["Forgelance", "19"],
            ["forgelanc", "19"],
            ["Bellaphone", "20"],
            ["cra", "9"],
            ["Sram", "4"],
            ["sarm", "4"],
            ["panda", "12"],
            ["Xélor", "5"],
            ["enutrof", "3"],
        ];
        for (const [input, expected] of cases) {
            expect(resolveBuildClassId(input), input).toBe(expected);
        }
        expect(resolveBuildClassId(8)).toBe("8");
        expect(resolveBuildClassId(19)).toBe("19");
        expect(resolveBuildClassId(20)).toBe("20");
        expect(resolveBuildClassId(999)).toBeNull();
        expect(resolveBuildClassId("inconnue")).toBeNull();
        expect(resolveBuildClassId("")).toBeNull();
    });

    it("expose le nom et l'icône réels de la classe (Forgelance = classId 19)", () => {
        expect(getBuildClassInfo("8")).toMatchObject({
            classId: "8",
            id: "iop",
            name: "Iop",
            icon: "/assets/dofus/classes/8.png",
        });
        expect(getBuildClassInfo("forgelance")).toMatchObject({
            classId: "19",
            id: "forgelance",
            name: "Forgelance",
            icon: "/assets/dofus/classes/20.png",
        });
    });

    it("filtre un build par classe, y compris via le texte brut ou previewData", () => {
        const iop = makeBuild("b-iop", { classId: "8", preview: { ch: 800 } });
        expect(matchBuild(iop, makeIntent("stuff eau Iop", { className: "yop" }))).toBe(true);
        expect(matchBuild(iop, makeIntent("stuff eau Iop"))).toBe(true);
        expect(matchBuild(iop, makeIntent("stuff eau", { className: "Féca" }))).toBe(false);

        const fecaFromPreview = makeBuild("b-feca", {
            classId: null,
            preview: { classId: 1, className: "Féca" },
        });
        expect(matchBuild(fecaFromPreview, makeIntent("stuff", { className: "feca" }))).toBe(true);
        expect(matchBuild(fecaFromPreview, makeIntent("stuff", { className: "iop" }))).toBe(false);
    });
});

describe("filtre de niveau", () => {
    it("accepte ±20 autour d'un niveau exact (borné 1–200)", () => {
        expect(LEVEL_TOLERANCE).toBe(20);
        const criteria = extractBuildCriteria(makeIntent("stuff eau 200", { level: 200 }));
        expect(criteria.exactLevel).toBe(200);
        expect(criteria.minLevel).toBe(180);
        expect(criteria.maxLevel).toBe(200);

        const matchLevel = (level: number) =>
            matchBuild(makeBuild("b", { preview: { level } }), makeIntent("stuff", { level: 200 }));
        expect(matchLevel(200)).toBe(true);
        expect(matchLevel(195)).toBe(true);
        expect(matchLevel(180)).toBe(true);
        expect(matchLevel(179)).toBe(false);
        expect(matchLevel(170)).toBe(false);
    });

    it("respecte une plage minLevel/maxLevel incluse et rejette un niveau illisible", () => {
        const intent = makeIntent("stuff niveau 190 à 200", { minLevel: 190, maxLevel: 200 });
        expect(matchBuild(makeBuild("b190", { preview: { level: 190 } }), intent)).toBe(true);
        expect(matchBuild(makeBuild("b200", { preview: { level: 200 } }), intent)).toBe(true);
        expect(matchBuild(makeBuild("b189", { preview: { level: 189 } }), intent)).toBe(false);
        expect(matchBuild(makeBuild("b-null", { preview: null }), intent)).toBe(false);
    });

    it("déduit le niveau du texte quand le routeur ne l'a pas fourni", () => {
        const criteria = extractBuildCriteria(makeIntent("stuff eau 195 Iop"));
        expect(criteria.exactLevel).toBe(195);
        expect(criteria.minLevel).toBe(175);
        expect(criteria.maxLevel).toBe(200);
        // Un nombre suivi de « PA » n'est pas un niveau.
        const paIntent = extractBuildCriteria(makeIntent("stuff eau 12 pa"));
        expect(paIntent.exactLevel).toBeNull();
    });
});

describe("seuils PA / PM et auteur", () => {
    it("détecte « beaucoup de PA / PM » dans la requête brute", () => {
        const paCriteria = extractBuildCriteria(makeIntent("stuff feu avec beaucoup de PA"));
        expect(paCriteria.minPa).toBe(HIGH_PA_THRESHOLD);
        expect(paCriteria.minPm).toBeNull();
        expect(matchBuild(
            makeBuild("b-pa", { preview: { pa: 10, pm: 4, in: 800 } }),
            makeIntent("stuff feu avec beaucoup de PA"),
        )).toBe(true);
        expect(matchBuild(
            makeBuild("b-pa", { preview: { pa: 9, pm: 4, in: 800 } }),
            makeIntent("stuff feu avec beaucoup de PA"),
        )).toBe(false);

        const pmCriteria = extractBuildCriteria(makeIntent("stuff eau plein de PM"));
        expect(pmCriteria.minPm).toBe(HIGH_PM_THRESHOLD);
        expect(matchBuild(
            makeBuild("b-pm", { preview: { pa: 8, pm: 5, ch: 800 } }),
            makeIntent("stuff eau plein de PM"),
        )).toBe(true);
        expect(matchBuild(
            makeBuild("b-pm", { preview: { pa: 8, pm: 4, ch: 800 } }),
            makeIntent("stuff eau plein de PM"),
        )).toBe(false);

        const bothCriteria = extractBuildCriteria(makeIntent("stuff eau un max de PA et de PM"));
        expect(bothCriteria.minPa).toBe(HIGH_PA_THRESHOLD);
        expect(bothCriteria.minPm).toBe(HIGH_PM_THRESHOLD);
        expect(matchBuild(makeBuild("b-missing", { preview: null }), makeIntent("stuff eau un max de PA"))).toBe(false);
    });

    it("filtre l'auteur par pseudo, insensible à la casse et aux accents", () => {
        const intent = makeIntent("stuff air de Wylan", { author: "Wylan" });
        expect(extractBuildCriteria(intent)).toMatchObject({
            author: "Wylan",
            elements: ["air"],
        });
        const wylan = makeBuild("b-wylan", { author: "Wylàn", preview: { ag: 800, ch: 0, fo: 0, in: 0 } });
        const autre = makeBuild("b-autre", { author: "Autre", preview: { ag: 800, ch: 0, fo: 0, in: 0 } });
        expect(matchBuild(wylan, intent)).toBe(true);
        expect(matchBuild(autre, intent)).toBe(false);
        // Le pseudo peut aussi être passé explicitement (profil résolu côté serveur).
        const sansAuteur = makeBuild("b-sans", { author: null, preview: { ag: 800, ch: 0, fo: 0, in: 0 } });
        expect(matchBuild(sansAuteur, intent, "Wylan")).toBe(true);
        expect(matchBuild(sansAuteur, intent, "Quelqu'un")).toBe(false);
    });
});

describe("extraction des critères de bout en bout", () => {
    it("résout « stuff eau 200 Iop » sans filtres structurés du routeur", () => {
        const criteria = extractBuildCriteria(makeIntent("stuff eau 200 Iop"));
        expect(criteria.elements).toEqual(["eau"]);
        expect(criteria.classId).toBe("8");
        expect(criteria.exactLevel).toBe(200);
        expect(criteria.minLevel).toBe(180);
        expect(criteria.maxLevel).toBe(200);
    });

    it("privilégie les filtres du routeur quand ils sont fournis", () => {
        const criteria = extractBuildCriteria(makeIntent("peu importe", {
            elements: ["feu"],
            className: "Cra",
            level: 150,
            author: "Wylan",
        }));
        expect(criteria).toMatchObject({
            elements: ["feu"],
            classId: "9",
            exactLevel: 150,
            author: "Wylan",
        });
    });
});

describe("score et classement des builds", () => {
    it("classe par pertinence texte (nom > tags > auteur), puis votes, puis nom", () => {
        const intent = makeIntent("stuff eau Iop", { elements: ["eau"], className: "Iop" });
        const premiere = makeBuild("b1", {
            name: "Stuff Eau Iop",
            tags: ["eau", "iop"],
            preview: { ch: 800, fo: 0, in: 0, ag: 0 },
            votes: 1,
        });
        const deuxieme = makeBuild("b2", {
            name: "Build polyvalent",
            tags: ["eau", "iop"],
            preview: { ch: 800, fo: 0, in: 0, ag: 0 },
            votes: 20,
        });
        const exclu = makeBuild("b3", {
            name: "Stuff Feu Iop",
            tags: ["feu", "iop"],
            preview: { in: 800, fo: 0, ch: 0, ag: 0 },
            votes: 100,
        });

        expect(scoreBuild(premiere, intent)).toBeGreaterThan(scoreBuild(deuxieme, intent));
        const ranked = rankBuilds([deuxieme, exclu, premiere], intent);
        expect(ranked.map((build) => build.id)).toEqual(["b1", "b2"]);
        expect(ranked.some((build) => build.id === "b3")).toBe(false);
        expect(rankBuilds([deuxieme, exclu, premiere], intent, 1).map((build) => build.id)).toEqual(["b1"]);
    });

    it("départage deux builds de même pertinence par le nombre de votes", () => {
        const intent = makeIntent("stuff eau", { elements: ["eau"] });
        const peuVote = makeBuild("b-peu", {
            name: "Stuff Eau",
            tags: ["eau"],
            preview: { ch: 500, fo: 0, in: 0, ag: 0 },
            votes: 2,
        });
        const tresVote = makeBuild("b-tres", {
            name: "Stuff Eau",
            tags: ["eau"],
            preview: { ch: 500, fo: 0, in: 0, ag: 0 },
            votes: 15,
        });
        expect(rankBuilds([peuVote, tresVote], intent).map((build) => build.id)).toEqual(["b-tres", "b-peu"]);
    });

    it("bonifie le score quand la requête cite le nom de l'auteur", () => {
        const build = makeBuild("b-wylan", {
            name: "Build Agilité",
            preview: { ag: 600, fo: 0, in: 0, ch: 0 },
            author: "Wylan",
        });
        const avecAuteur = scoreBuild(build, makeIntent("stuff air de Wylan", { elements: ["air"], author: "Wylan" }));
        const sansAuteur = scoreBuild(build, makeIntent("stuff air", { elements: ["air"] }));
        expect(avecAuteur).toBeGreaterThan(sansAuteur);
    });
});

describe("stats clés pour les faits de carte", () => {
    it("extrait PA, PM, niveau, classe, élément dominant et % Do élément", () => {
        const build = makeBuild("b-eau", {
            classId: "8",
            preview: { level: 200, pa: 12, pm: 6, ch: 1323, fo: 185, in: 185, ag: 132, doEau: 25 },
        });
        const stats = extractBuildKeyStats(build);
        expect(stats).toMatchObject({
            level: 200,
            pa: 12,
            pm: 6,
            classId: "8",
            className: "Iop",
            classIcon: "/assets/dofus/classes/8.png",
            isMulti: false,
        });
        expect(stats.dominantElements).toEqual([{ element: "eau", value: 1323 }]);
        expect(stats.elementPercents).toMatchObject({ eau: 25 });
    });

    it("liste les éléments dominants d'un build multi, triés par valeur", () => {
        const build = makeBuild("b-multi", {
            preview: { level: 199, pa: 11, pm: 5, fo: 700, in: 700, ch: 600, ag: 500 },
        });
        const stats = extractBuildKeyStats(build);
        expect(stats.isMulti).toBe(true);
        expect(stats.dominantElements.map((entry) => entry.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(stats.dominantElements[0].value).toBe(700);
    });
});
