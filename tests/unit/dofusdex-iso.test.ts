/**
 * DofusDex ISO client 3.8 — contenu, types d'étapes, drapeaux de quêtes et ponts UI.
 *
 * Garde-fous :
 *  - les 31 progressions du client sont rattachées à un DofusItem (dont Dofawa,
 *    Dofus Kaliptus, Dotruche, Réunification) dans l'ordre officiel ;
 *  - le type 4 du client = autre Dofus (jamais un succès homonyme) ;
 *  - les quêtes portent leurs drapeaux client (Quête de donjon / Quête de groupe)
 *    et leur type d'icône ; les objectifs non-quêtes des succès sont conservés ;
 *  - l'Ocre garde ses quêtes et pointe vers le profil Metamob de la personne ;
 *  - la fiche distingue Prérequis / Étapes / Succès / Dofus requis / Quêtes / PNJ.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import dex from "../../public/game-data/dofusdex.json";
import { buildDofusFicheChains } from "@/lib/dofus-fiche";
import { DOFUS_KIND, buildQuestTree, isDofusLink, isPlayableQuest, questProgress } from "@/lib/dofus-quest-tree";
import { canonicalDofusKey } from "@/lib/dofusdex";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";

const ROOT = process.cwd();
const read = (relative: string) => fs.readFileSync(path.join(ROOT, relative), "utf8");
const readJson = <T>(relative: string): T => JSON.parse(read(relative)) as T;
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

type DexStep = {
    type: string;
    id: number;
    name: string;
    minLevel?: number | null;
    maxLevel?: number | null;
    hideObjectives?: boolean;
    isDungeonQuest?: boolean;
    isPartyQuest?: boolean;
    questTypeKey?: string;
    dungeons?: Array<{ id: number; name: string }>;
    objectives?: Array<{
        type: string;
        id: number;
        name: string;
        isDungeonQuest?: boolean;
        isPartyQuest?: boolean;
        questTypeKey?: string;
        dungeons?: Array<{ id: number; name: string }>;
    }>;
};
type DexEntry = {
    id: number;
    name: string;
    order: number;
    minLevel: number | null;
    maxLevel: number | null;
    prerequisites: DexStep[];
    steps: DexStep[];
};
type DofusItemRow = { slug: string; name: string; displayOrder: number; imageUrl: string | null };

const dofusdex = dex as unknown as { dofus: DexEntry[] };
const items = readJson<DofusItemRow[]>("prisma/seed-data/dofus-quests/dofus-items.json");

describe("DofusDex ISO — 31 Dofus et ordre client", () => {
    it("chaque progression du client a un DofusItem, dans le même ordre d'affichage", () => {
        expect(dofusdex.dofus).toHaveLength(31);
        expect(items).toHaveLength(31);
        const itemKeys = new Set(items.map((item) => canonicalDofusKey(item.name)));
        for (const progression of dofusdex.dofus) {
            expect(itemKeys.has(canonicalDofusKey(progression.name)), progression.name).toBe(true);
        }
        const dexOrder = [...dofusdex.dofus]
            .sort((a, b) => a.order - b.order)
            .map((entry) => canonicalDofusKey(entry.name));
        const itemOrder = [...items]
            .sort((a, b) => a.displayOrder - b.displayOrder)
            .map((item) => canonicalDofusKey(item.name));
        expect(itemOrder).toEqual(dexOrder);
    });

    it("les 4 Dofus historiquement absents ont un asset local et une icône résolue", () => {
        for (const [slug, name, file] of [
            ["dofawa", "Dofawa", "Dofus_Dofawa.png"],
            ["kaliptus", "Dofus Kaliptus", "Dofus_Kaliptus.png"],
            ["dotruche", "Dotruche", "Dofus_Dotruche.png"],
            ["reunification", "Réunification", "Dofus_Reunification.png"],
        ] as const) {
            expect(fs.existsSync(path.join(ROOT, "public/module-dofus", file)), file).toBe(true);
            expect(resolveDofusImageUrl(slug, null, name)).toBe(`/module-dofus/${file}`);
        }
    });
});

describe("DofusDex ISO — types, drapeaux et contenu client", () => {
    const allSteps = dofusdex.dofus.flatMap((entry) => [...entry.prerequisites, ...entry.steps]);
    const allObjectives = allSteps.flatMap((step) => step.objectives ?? []);

    it("résout les 27 étapes type 4 en Dofus (et non en succès)", () => {
        const dofusSteps = allSteps.filter((step) => step.type === "dofus");
        expect(dofusSteps).toHaveLength(27);
        expect(allSteps.some((step) => step.type === "achievement" && step.name === "Benjamin")).toBe(false);
        const reunification = dofusdex.dofus.find((entry) => entry.name === "Réunification")!;
        expect(reunification.prerequisites.filter((s) => s.type === "dofus").map((s) => s.name)).toEqual([
            "Dofus Argenté",
            "Dofus Émeraude",
            "Dofus Pourpre",
            "Dofus Turquoise",
            "Dofus Ocre",
            "Dofus Ivoire",
            "Dofus Ébène",
        ]);
        const argent = allSteps.find((step) => step.type === "dofus" && step.name === "Dofus Argenté");
        expect([argent?.minLevel, argent?.maxLevel]).toEqual([15, 40]);
    });

    it("porte les drapeaux client Quête de donjon / Quête de groupe et le type d'icône", () => {
        const quests = [
            ...allSteps.filter((step) => step.type === "quest"),
            ...allObjectives.filter((objective) => objective.type === "quest"),
        ];
        expect(quests.length).toBe(690);
        expect(quests.every((quest) => typeof quest.questTypeKey === "string" && quest.questTypeKey.length > 0)).toBe(true);
        const dungeonQuests = quests.filter((quest) => quest.isDungeonQuest === true);
        expect(dungeonQuests.some((quest) => quest.id === 2442 && quest.name === "La raison du plus fort")).toBe(true);
        expect(dungeonQuests.some((quest) => quest.id === 2446)).toBe(false); // Pas de fumée sans feu n'est pas un donjon
        const partyQuests = quests.filter((quest) => quest.isPartyQuest === true);
        expect(partyQuests.some((quest) => quest.id === 1665 && quest.name === "L'ombre et la proie")).toBe(true);
    });

    it("récupère les donjons associés aux quêtes de donjon depuis les objectifs client", () => {
        const quest = (id: number) => {
            for (const entry of dofusdex.dofus) {
                for (const step of [...entry.prerequisites, ...entry.steps]) {
                    if (step.type === "quest" && step.id === id) return step;
                    for (const objective of step.objectives ?? []) {
                        if (objective.type === "quest" && objective.id === id) return objective;
                    }
                }
            }
            return undefined;
        };
        expect(quest(2442)?.dungeons).toEqual([{ id: 138, name: "Akadémie des Gobs" }]);
        expect(quest(2443)?.dungeons).toEqual([{ id: 25, name: "Grotte Hesque" }]);
        expect(quest(834)?.dungeons).toEqual([{ id: 52, name: "Château du Wa Wabbit" }]);
        expect(quest(2086)?.dungeons).toEqual([{ id: 114, name: "Sanctuaire de Torkélonia" }]);
        const withDungeons = allSteps
            .filter((step) => step.type === "quest")
            .concat(allObjectives.filter((objective) => objective.type === "quest"))
            .filter((entry) => Array.isArray(entry.dungeons) && entry.dungeons.length > 0);
        expect(withDungeons.length).toBeGreaterThan(150);
    });

    it("expose les quêtes de l'Ocre et les objectifs de Kaliptus / Dotruche", () => {
        const ocre = dofusdex.dofus.find((entry) => entry.name === "Dofus Ocre")!;
        const ocreAmbre = ocre.steps.find((step) => step.id === 5220)!;
        expect(ocreAmbre.name).toBe("Ocre d'ambre");
        expect((ocreAmbre.objectives ?? []).filter((o) => o.type === "quest").map((o) => o.name)).toEqual([
            "Le Dofus et l'alchimiste",
            "La raison du plus fort",
            "Après lui, le déluge",
            "Comme un corbac sur sa branche",
            "Rester planté là",
            "Pas de fumée sans feu",
            "Quand les esprits s'échauffent",
            "Le serment de l'ambre",
        ]);
        const kaliptus = dofusdex.dofus.find((entry) => entry.name === "Dofus Kaliptus")!;
        expect(JSON.stringify(kaliptus.steps)).toContain("Parler à Skeunk après l'avoir vaincu dans son donjon");
        const dotruche = dofusdex.dofus.find((entry) => entry.name === "Dotruche")!;
        expect(JSON.stringify(dotruche.steps)).toContain("Bien velu, c'est Kerubim");
        const reunification = dofusdex.dofus.find((entry) => entry.name === "Réunification")!;
        expect(reunification.steps.some((step) => step.name === "Six sur six")).toBe(true);
    });
});

describe("DofusDex ISO — fiche, drapeaux et arbre", () => {
    it("buildDofusFicheChains enrichit Dofus requis, succès masqué, drapeaux et PNJ", () => {
        const chains = buildDofusFicheChains([
            {
                id: "main",
                sectionType: "DOFUSDEX_MAIN",
                sectionName: "Trame officielle (DofusDex)",
                chainOrder: 0,
                entries: [
                    {
                        id: "dofus-argent",
                        name: "Dofus Argenté",
                        entryKind: "DOFUS",
                        dofusdbId: 7,
                        stepOrder: 0,
                        requirements: { minLevel: 15, maxLevel: 40 },
                    },
                    {
                        id: "ach",
                        name: "Des débuts exemplaires",
                        entryKind: "ACHIEVEMENT",
                        dofusdbId: 644,
                        stepOrder: 1,
                        requirements: { hideObjectives: true },
                        objectives: [
                            { order: -1, objectiveId: null, type: "achievement", id: 644, name: "Des débuts exemplaires", isAchievement: true },
                            { order: 0, objectiveId: 1707, type: "objective", id: 1707, name: "Poussé par le vent" },
                            { order: 1, objectiveId: 1, type: "quest", id: 999, name: "Quête enfant" },
                        ],
                    },
                    {
                        id: "q",
                        name: "La raison du plus fort",
                        entryKind: "QUEST",
                        questType: "principale",
                        dofusdbId: 2442,
                        stepOrder: 2,
                        level: 40,
                        requirements: {
                            isDungeonQuest: true,
                            isPartyQuest: true,
                            minLevel: 40,
                            maxLevel: 40,
                            dungeons: [{ id: 138, name: "Akadémie des Gobs" }],
                        },
                        dungeonsRequired: [
                            {
                                dungeonId: "dun-138",
                                slug: "akademie-des-gobs",
                                dofusdbId: 138,
                                name: "Akadémie des Gobs",
                                bossName: "Directeur Grunob",
                                level: 40,
                                imageUrl: null,
                            },
                        ],
                    },
                    {
                        id: "npc",
                        name: "Otomaï",
                        entryKind: "QUEST",
                        questType: "NPC",
                        dofusdbId: 914,
                        stepOrder: 3,
                    },
                ],
            },
        ]);
        const [argent, ach, quest, npc] = chains[0].entries;
        expect(argent.isDofusLink).toBe(true);
        expect(argent.dofusTargetSlug).toBe("argente");
        expect([argent.minLevel, argent.maxLevel]).toEqual([15, 40]);
        expect(argent.iconUrl).toBe("/module-dofus/Dofus_Argente.png");
        expect(argent.dofusdbUrl).toBeNull();
        expect(ach.hideObjectives).toBe(true);
        expect(ach.objectives.map((objective) => objective.name)).toEqual(["Poussé par le vent"]);
        expect(quest.isDungeonQuest).toBe(true);
        expect(quest.isPartyQuest).toBe(true);
        expect(quest.dungeons).toEqual([
            {
                key: "138-Akadémie des Gobs",
                id: 138,
                name: "Akadémie des Gobs",
                slug: "akademie-des-gobs",
                pageId: "dun-138",
            },
        ]);
        expect(quest.iconUrl).toBe("/assets/dofus/quests/type-principale.webp");
        expect(npc.isNpc).toBe(true);
        expect(npc.dofusdbUrl).toBeNull();
    });

    it("les liens Dofus et les PNJ ne comptent jamais comme quêtes jouables", () => {
        const tree = buildQuestTree([
            { id: "ach", entryKind: "ACHIEVEMENT", stepOrder: 0 },
            { id: "dofus", entryKind: DOFUS_KIND, stepOrder: 1 },
            { id: "npc", entryKind: "QUEST", questType: "NPC", stepOrder: 2 },
            { id: "q", entryKind: "QUEST", questType: "principale", stepOrder: 3, parentEntryId: "ach" },
        ]);
        expect(tree.quests.map((entry) => entry.id)).toEqual(["q"]);
        expect(questProgress(tree, new Set(["q"]))).toEqual({ completed: 1, total: 1, percent: 100 });
        expect(isDofusLink({ entryKind: DOFUS_KIND })).toBe(true);
        expect(isPlayableQuest({ entryKind: DOFUS_KIND })).toBe(false);
        expect(isPlayableQuest({ entryKind: "QUEST", questType: "NPC" })).toBe(false);
    });

    it("la fiche distingue visuellement les types et ne contient pas le bandeau Metamob", () => {
        const trame = codeOnly(read("src/components/dofus-quests/DofusFicheTrame.tsx"));
        for (const label of [
            "Prérequis",
            "Étapes",
            "Dofus requis",
            "Succès",
            "Quête de donjon",
            "Quête de groupe",
            "Objectif",
            "PNJ",
            "Objectifs masqués dans le DofusDex",
            "obtainedDofusSlugs",
            "Tout replier",
            "Tout déplier",
            "Déplier (",
            "Donjon ·",
            "dungeonFicheHref",
        ]) {
            expect(trame, label).toContain(label);
        }
        expect(trame).not.toContain("Metamob");
        expect(trame).not.toContain("Ordre");
        expect(trame).not.toContain("Progression");
    });

    it("la fiche aère les blocs succès comme les autres lignes", () => {
        const css = codeOnly(read("src/app/da-wakfu.css"));
        const blockRule =
            css.match(/\.da-fiche-rail\s*>\s*\.da-row,\s*\.da-fiche-rail\s*>\s*\.da-fiche-ach\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(blockRule).toMatch(/margin-bottom:\s*1\.2rem/);
        expect(css).toMatch(/\.da-fiche-ach\s*>\s*\.da-row:not\(:last-child\)\s*\{[^}]*margin-bottom:\s*\.9rem/);
        expect(css).toMatch(
            /\.da-fiche-children\s*>\s*\.da-row,\s*\.da-fiche-children\s*>\s*\.da-fiche-ach\s*\{[^}]*margin-bottom:\s*\.95rem/,
        );
    });

    it("l'Ocre s'ouvre sur ses quêtes et pointe vers le profil Metamob de la personne", () => {
        const page = codeOnly(read("src/app/dashboard/[guildId]/quetes-dofus/[dofusSlug]/page.tsx"));
        expect(page).not.toContain("redirect(`/dashboard/${guildId}/quete-ocre`)");
        expect(page).toContain("metamobProfileUrl(user.metamobPseudo)");
        expect(page).toContain("Profil Metamob");
        expect(page).toContain("Suivi Ocre");
        expect(page).toContain("/quete-ocre");
        const card = codeOnly(read("src/components/dofus-quests/DofusGemCard.tsx"));
        expect(card).not.toContain('dofus.slug === "ocre"');
        expect(card).toContain("/quetes-dofus/${dofus.slug}");
    });
});
