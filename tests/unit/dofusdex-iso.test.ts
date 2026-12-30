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
import { evaluateQuestPrereqs } from "@/lib/dofus-prereq";
import { canonicalDofusKey, parseDofusDexFile } from "@/lib/dofusdex";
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
    questPrereqs?: {
        and?: Array<{ id: number; name: string }>;
        or?: Array<Array<{ id: number; name: string }>>;
    };
    objectives?: Array<{
        type: string;
        id: number;
        name: string;
        isDungeonQuest?: boolean;
        isPartyQuest?: boolean;
        questTypeKey?: string;
        dungeons?: Array<{ id: number; name: string }>;
        questPrereqs?: {
            and?: Array<{ id: number; name: string }>;
            or?: Array<Array<{ id: number; name: string }>>;
        };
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

    it("extrait les prérequis entre quêtes du startCriterion client (ET et choix OU)", () => {
        const quests = new Map<number, DexStep>();
        for (const entry of dofusdex.dofus) {
            for (const step of [...entry.prerequisites, ...entry.steps]) {
                for (const candidate of [step, ...(step.objectives ?? [])]) {
                    if (candidate.type === "quest" && !quests.has(candidate.id)) {
                        quests.set(candidate.id, candidate as DexStep);
                    }
                }
            }
        }
        const withPrereqs = [...quests.values()].filter((quest) => quest.questPrereqs);
        expect(withPrereqs.length).toBe(352);

        expect(quests.get(2442)?.questPrereqs?.and?.map((ref) => ref.id)).toEqual([232, 1462, 1781, 439]);
        expect(quests.get(557)?.questPrereqs?.and?.map((ref) => ref.id)).toEqual([556]);
        expect(quests.get(1317)?.questPrereqs?.or?.[0]?.map((ref) => ref.id)).toEqual([710, 711, 1316]);
        const withOr = [...quests.values()].filter((quest) => (quest.questPrereqs?.or?.length ?? 0) > 0);
        expect(withOr.map((quest) => quest.id).sort((a, b) => a - b)).toEqual([1317, 1329, 1960]);

        const parsed = parseDofusDexFile({
            unresolved: [],
            dofus: [
                {
                    id: 1,
                    name: "Dofus Test",
                    order: 0,
                    prerequisites: [],
                    steps: [
                        {
                            order: 0,
                            type: "quest",
                            id: 100,
                            name: "Quête B",
                            level: 10,
                            hideObjectives: false,
                            objectives: [],
                            questPrereqs: {
                                and: [
                                    { id: 99, name: "Quête A" },
                                    { id: 100, name: "Soi-même" },
                                ],
                                or: [[
                                    { id: 99, name: "Quête A (choix)" },
                                    { id: 98, name: "Alternative 1" },
                                    { id: 97, name: "Alternative 2" },
                                ]],
                            },
                        },
                    ],
                },
            ],
        });
        const step = parsed.dofus[0].steps[0];
        expect(step.questPrereqs?.and.map((ref) => ref.id)).toEqual([99]);
        // Le même id peut être requis en ET et proposé en choix : les deux listes restent complètes.
        expect(step.questPrereqs?.or[0].map((ref) => ref.id)).toEqual([99, 98, 97]);
    });

    it("résout les prérequis vers les entrées locales et les prérequis externes", () => {
        const chains = buildDofusFicheChains(
            [
                {
                    id: "main",
                    sectionType: "DOFUSDEX_MAIN",
                    sectionName: "Trame",
                    chainOrder: 0,
                    entries: [
                        { id: "q1", name: "L'île des naufragés", entryKind: "QUEST", dofusdbId: 232, stepOrder: 0 },
                        {
                            id: "q2",
                            name: "La raison du plus fort",
                            entryKind: "QUEST",
                            dofusdbId: 2442,
                            stepOrder: 1,
                            status: "NOT_STARTED",
                            requirements: {
                                questPrereqs: {
                                    and: [
                                        { id: 232, name: "L'île des naufragés" },
                                        { id: 1484, name: "Voyage, voyage" },
                                        { id: 439, name: "L'éternelle moisson" },
                                    ],
                                    or: [[{ id: 1001, name: "Une alternative" }]],
                                },
                            },
                        },
                    ],
                },
            ],
            {
                prereqTargets: new Map([
                    [232, { entryId: "q1", dofusSlug: "ocre", dofusName: "Dofus Ocre" }],
                    [1484, { entryId: "ext-1", dofusSlug: "veilleur", dofusName: "Dofus des Veilleurs" }],
                    [1001, { entryId: "ext-2", dofusSlug: "emeraude", dofusName: "Dofus Émeraude" }],
                ]),
            },
        );
        const q2 = chains[0].entries.find((entry) => entry.id === "q2")!;
        expect(q2.questPrereqs.and).toEqual([
            {
                questId: 232,
                name: "L'île des naufragés",
                entryId: "q1",
                noobsUrl: expect.stringContaining("dofuspourlesnoobs.com"),
                dofusSlug: "ocre",
                dofusName: "Dofus Ocre",
            },
            {
                questId: 1484,
                name: "Voyage, voyage",
                entryId: "ext-1",
                noobsUrl: expect.stringContaining("dofuspourlesnoobs.com"),
                dofusSlug: "veilleur",
                dofusName: "Dofus des Veilleurs",
            },
            {
                questId: 439,
                name: "L'éternelle moisson",
                entryId: null,
                noobsUrl: expect.stringContaining("dofuspourlesnoobs.com"),
                dofusSlug: null,
                dofusName: null,
            },
        ]);
        // La quête inconnue (439, hors DofusDex) ne bloque pas ; les connues bloquent.
        expect(evaluateQuestPrereqs(q2.questPrereqs, new Set(), "q2").blocked).toBe(true);
        expect(evaluateQuestPrereqs(q2.questPrereqs, new Set(["q1", "ext-1"]), "q2").blocked).toBe(true);
        expect(evaluateQuestPrereqs(q2.questPrereqs, new Set(["q1", "ext-1", "ext-2"]), "q2").blocked).toBe(false);

        const external = buildDofusFicheChains(
            [
                {
                    id: "external-prereqs",
                    sectionType: "DOFUSDEX_MAIN",
                    sectionName: "Prérequis hors trame",
                    chainOrder: 0,
                    entries: [
                        {
                            id: "ext-1",
                            name: "Voyage, voyage",
                            entryKind: "QUEST",
                            dofusdbId: 1484,
                            dofusSlug: "veilleur",
                            dofusName: "Dofus des Veilleurs",
                        },
                    ],
                },
            ],
            { prereqTargets: new Map() },
        );
        expect(external[0].entries[0].originDofusSlug).toBe("veilleur");
        expect(external[0].entries[0].originDofusName).toBe("Dofus des Veilleurs");
        expect(external[0].entries[0].dplnUrl).toContain("dofuspourlesnoobs.com");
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
                                imageUrl: "/game-data/dungeons/akademie.webp",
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
                bossName: "Directeur Grunob",
                imageUrl: "/game-data/dungeons/akademie.webp",
                level: 40,
                slug: "akademie-des-gobs",
                pageId: "dun-138",
            },
        ]);
        expect(quest.iconUrl).toBe("/assets/dofus/quests/type-principale.webp");
        expect(npc.isNpc).toBe(true);
        expect(npc.npcId).toBe(914);
        expect(quest.npcId).toBeNull();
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
            "Je suis ici",
            "Reprendre :",
            "Prochaine quête :",
            "Masquer les validées",
            "Rechercher dans la fiche Dofus",
            "Retour à la quête d'origine",
            "Revenir",
            "da-qtitle-link",
            "dplnUrl",
            "À terminer avant :",
            "L'une de :",
            "Prérequis hors trame",
            "da-fiche-prereq-hints",
            "data-focused",
            "onBookmark",
            "DofusBossModal",
            "DofusEntryMembersModal",
            "da-fiche-jalon-trigger",
            "Voir les membres du jalon",
            "da-fiche-boss-icon",
            "onOpenBoss",
            "onOpenMembers",
            "BossFlagImage",
            "da-fiche-dungeon-group",
            "Donjons ×",
        ]) {
            expect(trame, label).toContain(label);
        }
        expect(trame).not.toContain("Metamob");
        expect(trame).not.toContain("Ordre");
        expect(trame).not.toContain("Progression");
    });

    it("la fiche ouvre une modale boss à onglets et une mini-modale des membres du jalon", () => {
        const bossModal = codeOnly(read("src/components/dofus-quests/DofusBossModal.tsx"));
        for (const label of [
            "da-boss-select",
            "getMonsterFicheBySegment",
            "MonsterFicheView",
            "getDofusBossFiche",
            "Composition de la salle",
            "portalContainer",
            "Fiche complète",
            "MonsterPortrait",
            "da-boss-roster-btn",
            "Revenir à la fiche du boss",
        ]) {
            expect(bossModal, label).toContain(label);
        }
        const membersModal = codeOnly(read("src/components/dofus-quests/DofusEntryMembersModal.tsx"));
        for (const label of [
            "getDofusEntryMembers",
            "getClass",
            "Membres du jalon",
            "da-entry-member",
            "Classe non renseignée",
            "portalContainer",
        ]) {
            expect(membersModal, label).toContain(label);
        }
        const actions = codeOnly(read("src/server/actions/dofus-quest-extras-actions.ts"));
        for (const label of [
            "getDofusBossFiche",
            "getDofusEntryMembers",
            "getDofusCommunityProgress",
            "buildDofusdexOverlayPayload",
            "requireQuestViewer",
            "safeParse",
            "bossFicheSchema",
            "overlayPayloadSchema",
        ]) {
            expect(actions, label).toContain(label);
        }
        const page = codeOnly(read("src/app/dashboard/[guildId]/quetes-dofus/[dofusSlug]/page.tsx"));
        expect(page).toContain("OpenDofusDexOverlayButton");
        expect(page).toContain("Overlay DofusDex");
        const layout = codeOnly(read("src/app/dashboard/[guildId]/layout.tsx"));
        expect(layout).toContain("DofusdexOverlayHost");
    });

    it("l'overlay DofusDex par Dofus est branché (PiP, communauté, modales dans la fenêtre)", () => {
        for (const file of [
            "src/components/dofus-quests/OpenDofusDexOverlayButton.tsx",
            "src/store/dofusdex-overlay-store.ts",
            "src/app/dashboard/[guildId]/_components/dofusdex-overlay-host.tsx",
            "src/components/dofus-quests/DofusDexOverlayClient.tsx",
        ]) {
            expect(fs.existsSync(path.join(ROOT, file)), file).toBe(true);
        }
        const overlay = codeOnly(read("src/components/dofus-quests/DofusDexOverlayClient.tsx"));
        for (const label of [
            "da-dofus-overlay",
            "renderCommunityBubbles",
            "DofusBossModal",
            "DofusEntryMembersModal",
            "portalContainer",
            "useOverlayToast",
            "Prérequis hors trame",
            "getDofusListWithProgress",
            "buildDofusdexOverlayPayload",
            "handleDofusChange",
            "da-dofus-overlay-select",
            "portalContainer?.ownerDocument",
            "inProgressIds",
        ]) {
            expect(overlay, label).toContain(label);
        }
        const button = codeOnly(read("src/components/dofus-quests/OpenDofusDexOverlayButton.tsx"));
        expect(button).toContain("buildDofusdexOverlayPayload");
        expect(button).toContain("openPipWindow");
        const host = codeOnly(read("src/app/dashboard/[guildId]/_components/dofusdex-overlay-host.tsx"));
        expect(host).toContain("createPortal");
        expect(host).toContain("OverlayToastProvider");
    });

    it("le serveur verrouille les quêtes bloquées et dévalide en cascade", () => {
        const actions = codeOnly(read("src/server/actions/dofus-quest-actions.ts"));
        expect(actions).toContain("loadDofusDexPrereqGraph");
        expect(actions).toContain("evaluateQuestPrereqs(");
        expect(actions).toContain("prereqRule");
        expect(actions).toContain("cascadeBlockedDependents(");
        expect(actions).toContain("Prérequis non validés");
        expect(actions).toContain("Prérequis non terminés");
        expect(actions).toContain("externalPrereqEntries");
        // Fermeture transitive des prérequis externes (ex. Balade en forêt → Ça sent le gaz).
        expect(actions).toContain("MAX_EXTERNAL_ENTRIES");
        expect(actions).toContain("pendingIds");
        expect(actions).toContain("readStoredQuestPrereqs(candidate.requirements)");
        expect(actions).not.toContain("cascade prerequisite completion failed");
    });

    it("la fiche DofusDex garde ses styles de verrou, de prérequis et de cible focalisée", () => {
        const css = codeOnly(read("src/app/da-wakfu.css"));
        for (const selector of [
            ".da-qtitle-link",
            ".da-fiche-lock-node",
            ".da-fiche-prereq-hints",
            ".da-fiche-prereq-link",
            ".da-fiche-search-input",
            ".da-fiche-jalon-trigger",
            ".da-fiche-boss-icon",
            ".da-boss-select-row",
            ".da-boss-select",
            ".da-boss-fiche",
            ".da-boss-roster",
            ".da-boss-roster-btn",
            ".da-fiche-dungeon-group",
            ".da-entry-member",
            ".da-dofus-overlay",
            ".da-dofus-overlay-select",
            ".da-overlay-members",
        ]) {
            expect(css).toContain(selector);
        }
        expect(css).toMatch(/\.da-row\[data-focused="true"\]\s+\.da-card/);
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
        expect(page).toContain("profile?tab=ocre");
        const card = codeOnly(read("src/components/dofus-quests/DofusGemCard.tsx"));
        expect(card).not.toContain('dofus.slug === "ocre"');
        expect(card).toContain("/quetes-dofus/${dofus.slug}");
    });
});
