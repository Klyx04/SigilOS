import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    DOFUSDEX_CHAIN_MAIN,
    DOFUSDEX_CHAIN_PREREQUISITE,
    planDofusDexImport,
    type DofusDexPlan,
    type DofusDexSnapshot,
} from "@/lib/dofusdex";

const readJson = (relative: string) =>
    JSON.parse(readFileSync(path.join(process.cwd(), relative), "utf8"));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function applyPlan(snapshot: DofusDexSnapshot, plan: DofusDexPlan): DofusDexSnapshot {
    const next = clone(snapshot);
    const itemIdBySlug = new Map(next.items.map((item) => [item.slug, item.id] as const));
    const chainIdByKey = new Map<string, string>();

    for (const op of plan.chainOps) {
        if (op.action === "create") {
            const dofusId = itemIdBySlug.get(op.dofusSlug)!;
            const id = `chain-${op.key}`;
            next.chains.push({ id, dofusId, ...op.data });
            chainIdByKey.set(op.key, id);
        } else {
            chainIdByKey.set(op.key, op.existingId!);
            if (op.action === "update") {
                const row = next.chains.find((candidate) => candidate.id === op.existingId);
                if (row) Object.assign(row, op.data);
            }
        }
    }
    for (const op of plan.entryOps) {
        const chainId = chainIdByKey.get(op.chainKey)!;
        if (op.action === "create") {
            next.entries.push({ id: op.id, chainId, ...op.data });
        } else if (op.action === "update") {
            const row = next.entries.find((candidate) => candidate.id === op.id);
            if (row) {
                for (const [key, value] of Object.entries(op.data)) {
                    if (value !== undefined) row[key] = value;
                }
                row.chainId = chainId;
            }
        }
    }
    return next;
}

function baseSnapshot(): DofusDexSnapshot {
    return {
        items: [{ id: "item-emeraude", slug: "emeraude", name: "Dofus Émeraude" }],
        chains: [
            {
                id: "legacy-chain",
                dofusId: "item-emeraude",
                sectionType: "MAIN_CHAIN",
                sectionName: "Ancienne trame",
                description: null,
                chainOrder: 0,
            },
        ],
        entries: [
            {
                id: "legacy-q-2001",
                chainId: "legacy-chain",
                name: "Quête héritée",
                dofusdbId: 2001,
                entryKind: "QUEST",
                parentEntryId: null,
                objectives: ["ancien objectif"],
            },
            {
                id: "legacy-absent",
                chainId: "legacy-chain",
                name: "Entrée absente du dév",
                dofusdbId: 9999,
                entryKind: "QUEST",
                parentEntryId: null,
            },
        ],
        dungeons: [
            {
                id: "dun-chateau",
                slug: "chateau-ensable",
                name: "Château Ensablé",
                bossName: "Mob l'Éponge",
                level: 190,
                imageUrl: null,
                dofusdbId: 19,
            },
            {
                id: "dun-blop",
                slug: "antre-blop",
                name: "Antre du Blop Multicolore Royal",
                bossName: "Blop Multicolore Royal",
                level: 120,
                imageUrl: null,
                dofusdbId: null,
            },
        ],
        progressByEntryId: { "legacy-q-2001": 4, "legacy-absent": 1 },
    };
}

function syntheticDex() {
    const achievement = (id: number, name: string, objectives: Record<string, unknown>[]) => ({
        order: 0,
        type: "achievement",
        id,
        name,
        level: 120,
        hideObjectives: false,
        objectives: [
            { order: -1, objectiveId: null, type: "achievement", id, name, level: 120, isAchievement: true },
            ...objectives,
        ],
    });
    return {
        generatedAt: "2026-12-14T18:16:40.285756+00:00",
        unresolved: [],
        dofus: [
            {
                id: 8,
                name: "Dofus Émeraude",
                minLevel: 40,
                maxLevel: 120,
                order: 6,
                prerequisites: [
                    {
                        order: 0,
                        type: "npc",
                        id: 100,
                        name: "Gardien du sanctuaire",
                        level: 10,
                        hideObjectives: false,
                        objectives: [],
                    },
                    achievement(1678, "Un citoyen modèle", [
                        { order: 0, objectiveId: 1, type: "quest", id: 2001, name: "Quête 1", level: 15 },
                        { order: 1, objectiveId: 2, type: "quest", id: 2002, name: "Quête 2", level: 15 },
                        {
                            order: 2,
                            objectiveId: 3,
                            type: "objective",
                            id: 5,
                            name: "Blop Multicolore Royal",
                            level: null,
                        },
                    ]),
                    { order: 2, type: "quest", id: 2003, name: "Quête prérequis", level: 40, hideObjectives: false, objectives: [] },
                ],
                steps: [
                    {
                        ...achievement(1048, "Vert émeraude", [
                            { order: 0, objectiveId: 11, type: "quest", id: 2005, name: "Quête enfant", level: 40 },
                            { order: 1, objectiveId: 12, type: "quest", id: 2004, name: "Quête partagée", level: 40 },
                        ]),
                        order: 0,
                    },
                    {
                        ...achievement(1049, "Second succès", [
                            { order: 0, objectiveId: 20, type: "quest", id: 2004, name: "Quête partagée", level: 40 },
                            { order: 1, objectiveId: 21, type: "objective", id: 6, name: "Niveau 120", level: null },
                        ]),
                        order: 1,
                    },
                    { order: 2, type: "quest", id: 2010, name: "Quête finale", level: 120, hideObjectives: false, objectives: [] },
                    { order: 3, type: "dungeon", id: 19, name: "Château Ensablé", level: null, hideObjectives: false, objectives: [] },
                ],
            },
        ],
    };
}

describe("dofusdex — import non destructif (plan)", () => {
    it("premier passage : crée les chaînes/entrées officielles, réutilise l'existant, résout les donjons", () => {
        const snapshot = baseSnapshot();
        const plan = planDofusDexImport({ dexRaw: syntheticDex(), snapshot, dryRun: true });
        const { report } = plan;

        expect(report.dryRun).toBe(true);
        expect(report.matchedDofus).toBe(1);
        expect(report.unmatchedProgressions).toEqual([]);
        expect(report.chains).toEqual({ created: 2, updated: 0, unchanged: 0 });
        expect(report.entries.byType).toEqual({ quest: 6, achievement: 3, npc: 1, dungeon: 1, dofus: 0 });
        expect(report.entries.created).toBe(10);
        expect(report.entries.updated).toBe(1);
        expect(report.entries.moved).toBe(1);
        expect(report.objectives.sharedQuests).toBe(1);
        expect(report.dungeons).toEqual({ resolved: 2, unresolved: 1 });
        expect(report.unresolvedDungeons).toEqual([
            {
                dofusSlug: "emeraude",
                dofusName: "Dofus Émeraude",
                stepType: "objective",
                id: 6,
                name: "Niveau 120",
            },
        ]);
        expect(report.progressRowsAffected).toBe(5);
        expect(report.operations).toBe(13);

        const legacyReuse = plan.entryOps.find((op) => op.id === "legacy-q-2001");
        expect(legacyReuse).toMatchObject({
            action: "update",
            moved: true,
            existingId: "legacy-q-2001",
            dexType: "quest",
        });
        expect(legacyReuse?.data.parentEntryId).toBe("emeraude-dex-achievement-1678");
        expect(legacyReuse?.chainKey).toBe(`emeraude::${DOFUSDEX_CHAIN_PREREQUISITE}`);

        const achievement = plan.entryOps.find((op) => op.id === "emeraude-dex-achievement-1678");
        expect(achievement?.data.entryKind).toBe("ACHIEVEMENT");
        expect(achievement?.data.weight).toBe(0);
        const achievementObjectives = achievement?.data.objectives as { type: string; entryId: string | null }[];
        expect(achievementObjectives.find((objective) => objective.type === "quest")?.entryId).toBe("legacy-q-2001");

        const sharedQuest = plan.entryOps.find((op) => op.id === "emeraude-dex-quest-2004");
        expect(sharedQuest?.data.parentEntryId).toBeNull();
        expect(sharedQuest?.action).toBe("create");
        expect(plan.entryOps.filter((op) => op.data.dofusdbId === 2004 && op.dexType === "quest")).toHaveLength(1);
        const secondAchievement = plan.entryOps.find((op) => op.id === "emeraude-dex-achievement-1049");
        const secondObjectives = secondAchievement?.data.objectives as { id: number | null; entryId: string | null }[];
        expect(secondObjectives.find((objective) => objective.id === 2004)?.entryId).toBe("emeraude-dex-quest-2004");

        const dungeonStep = plan.entryOps.find((op) => op.id === "emeraude-dex-dungeon-19");
        expect(dungeonStep?.data.isDungeon).toBe(true);
        expect(dungeonStep?.data.weight).toBe(1);
        expect(dungeonStep?.data.dungeonsRequired).toEqual([
            expect.objectContaining({ dungeonId: "dun-chateau", dofusdbId: 19 }),
        ]);

        const npc = plan.entryOps.find((op) => op.id === "emeraude-dex-npc-100");
        expect(npc?.data.isOptional).toBe(true);
        expect(npc?.data.weight).toBe(0);
        expect(plan.chainOps.map((op) => op.data.sectionType).sort()).toEqual(
            [DOFUSDEX_CHAIN_MAIN, DOFUSDEX_CHAIN_PREREQUISITE].sort(),
        );
        expect(plan.entryOps.some((op) => (op.action as string) === "delete")).toBe(false);
    });

    it("deuxième passage : 0 changement, id réutilisé et progression conservée", () => {
        const snapshot1 = applyPlan(baseSnapshot(), planDofusDexImport({
            dexRaw: syntheticDex(),
            snapshot: baseSnapshot(),
        }));
        const plan2 = planDofusDexImport({ dexRaw: syntheticDex(), snapshot: snapshot1 });
        expect(plan2.report.chains).toEqual({ created: 0, updated: 0, unchanged: 2 });
        expect(plan2.report.entries.created).toBe(0);
        expect(plan2.report.entries.updated).toBe(0);
        expect(plan2.report.entries.moved).toBe(0);
        expect(plan2.report.entries.unchanged).toBe(11);
        expect(plan2.report.operations).toBe(0);
        expect(plan2.report.progressRowsAffected).toBe(5);
        expect(snapshot1.entries.find((entry) => entry.id === "legacy-absent")).toBeTruthy();
        expect(snapshot1.progressByEntryId).toEqual({ "legacy-q-2001": 4, "legacy-absent": 1 });
        expect(snapshot1.entries.find((entry) => entry.id === "legacy-q-2001")?.chainId).toBe(
            `chain-emeraude::${DOFUSDEX_CHAIN_PREREQUISITE}`,
        );
    });

    it("convertit en place un ancien type 4 importé comme succès (sans doublon ni objectif périmé)", () => {
        const realDex = readJson("public/game-data/dofusdex.json");
        const snapshot: DofusDexSnapshot = {
            items: [{ id: "item-reunification", slug: "reunification", name: "Réunification" }],
            chains: [
                {
                    id: "chain-pre",
                    dofusId: "item-reunification",
                    sectionType: DOFUSDEX_CHAIN_PREREQUISITE,
                    sectionName: "Prérequis officiels (DofusDex)",
                    description: "Prérequis officiels du DofusDex (client du jeu)",
                    chainOrder: 0,
                },
                {
                    id: "chain-main",
                    dofusId: "item-reunification",
                    sectionType: DOFUSDEX_CHAIN_MAIN,
                    sectionName: "Trame officielle (DofusDex)",
                    description: "Étapes officielles du DofusDex (client du jeu)",
                    chainOrder: 1,
                },
            ],
            entries: [
                {
                    id: "reunification-dex-achievement-7",
                    chainId: "chain-pre",
                    name: "Benjamin",
                    dofusdbId: 7,
                    entryKind: "ACHIEVEMENT",
                    parentEntryId: null,
                    objectives: [{ order: 0, name: "ancien objectif" }],
                },
            ],
            dungeons: [],
        };
        const plan = planDofusDexImport({ dexRaw: realDex, snapshot });
        const converted = plan.entryOps.find((op) => op.id === "reunification-dex-achievement-7");
        expect(converted).toMatchObject({
            action: "update",
            dexType: "dofus",
        });
        expect(converted?.data.entryKind).toBe("DOFUS");
        expect(converted?.data.name).toBe("Dofus Argenté");
        expect(converted?.data.weight).toBe(0);
        expect(converted?.data.objectives).toBeNull();
        expect(plan.entryOps.some((op) => op.id === "reunification-dex-dofus-7")).toBe(false);
    });

    it("données réelles : 31 Dofus suivis, 835 entrées officielles, 2e passage = 0 changement", () => {
        const itemsJson = readJson("prisma/seed-data/dofus-quests/dofus-items.json") as {
            slug: string;
            name: string;
        }[];
        const items = itemsJson.map((item) => ({ id: `item-${item.slug}`, slug: item.slug, name: item.name }));
        const dexRaw = readJson("public/game-data/dofusdex.json");
        const snapshot: DofusDexSnapshot = { items, chains: [], entries: [], dungeons: [] };
        const plan = planDofusDexImport({ dexRaw, snapshot });
        const { report } = plan;

        expect(report.matchedDofus).toBe(31);
        expect(report.unmatchedProgressions).toEqual([]);
        expect(report.source.counts).toEqual({
            dofus: 31,
            steps: 116,
            prerequisites: 109,
            objectives: 759,
            unresolved: 0,
        });
        expect(report.chains.created).toBe(62);
        expect(report.entries.byType).toEqual({ quest: 690, achievement: 108, npc: 10, dungeon: 0, dofus: 27 });
        expect(report.entries.created).toBe(835);
        expect(report.objectives).toEqual({ quests: 610, achievements: 108, other: 41, sharedQuests: 0 });
        expect(report.dungeons).toEqual({ resolved: 0, unresolved: 41 });
        expect(report.operations).toBe(62 + 835);

        const dofusOps = plan.entryOps.filter((op) => op.dexType === "dofus");
        expect(dofusOps).toHaveLength(27);
        for (const op of dofusOps) {
            expect(op.data.entryKind).toBe("DOFUS");
            expect(op.data.weight).toBe(0);
            expect(op.data.requirements).toEqual(
                expect.objectContaining({ minLevel: expect.any(Number), maxLevel: expect.any(Number) }),
            );
        }
        const dungeonQuests = plan.entryOps.filter((op) => op.dexType === "quest" && (op.data.requirements as any)?.isDungeonQuest === true);
        expect(dungeonQuests.length).toBeGreaterThan(100);
        expect(dungeonQuests.every((op) => op.data.questType !== "QUEST")).toBe(true);
        const partyQuests = plan.entryOps.filter((op) => op.dexType === "quest" && (op.data.requirements as any)?.isPartyQuest === true);
        expect(partyQuests.length).toBeGreaterThan(10);
        const hiddenAchievements = plan.entryOps.filter((op) => op.dexType === "achievement" && (op.data.requirements as any)?.hideObjectives === true);
        expect(hiddenAchievements.length).toBeGreaterThan(0);

        for (const dofus of plan.preview) {
            const dbIds = dofus.chains.flatMap((chain) => chain.entries.map((entry) => entry.dofusdbId));
            expect(new Set(dbIds).size, dofus.slug).toBe(dbIds.length);
            const achievements = dofus.chains
                .flatMap((chain) => chain.entries)
                .filter((entry) => entry.dexType === "achievement");
            for (const achievement of achievements) {
                expect(achievement.entryKind).toBe("ACHIEVEMENT");
                expect(achievement.weight).toBe(0);
            }
        }

        const snapshot2 = applyPlan(snapshot, plan);
        snapshot2.progressByEntryId = { [plan.entryOps[0].id]: 2 };
        const plan2 = planDofusDexImport({ dexRaw, snapshot: snapshot2 });
        expect(plan2.report.chains).toEqual({ created: 0, updated: 0, unchanged: 62 });
        expect(plan2.report.entries.created).toBe(0);
        expect(plan2.report.entries.updated).toBe(0);
        expect(plan2.report.entries.moved).toBe(0);
        expect(plan2.report.entries.unchanged).toBe(835);
        expect(plan2.report.operations).toBe(0);
        expect(plan2.report.progressRowsAffected).toBe(2);
    });
});

describe("dofusdex — garde-fous de livraison", () => {
    const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

    it("le service importe en transaction sans suppression ni écriture de progression", () => {
        const service = read("src/server/dofusdex-sync-service.ts");
        expect(service).not.toMatch(/\.deleteMany\s*\(|\.delete\s*\(/);
        expect(service).not.toMatch(/playerDofusQuestProgress\.(create|update|upsert|delete)/);
        expect(service).toContain("$transaction");
        expect(service).toContain("DOFUSDEX_SYNC_MAX_OPERATIONS");
        expect(service).toContain("apply === true");
    });

    it("le script CLI est en dry-run par défaut avec --apply explicite", () => {
        const script = read("scripts/import-dofusdex.ts");
        expect(script).toContain("let apply = false");
        expect(script).toContain('arg === "--apply"');
        expect(script).toContain("runDofusDexSync({ apply })");
        expect(script).not.toContain("api.dofusdb.fr");
        expect(script).not.toMatch(/\.deleteMany\s*\(/);
    });

    it("la bibliothèque d'import reste pure (aucun réseau, aucun accès base)", () => {
        const lib = read("src/lib/dofusdex.ts");
        expect(lib).not.toContain("fetch(");
        expect(lib).not.toContain("api.dofusdb.fr");
        expect(lib).not.toContain("@/lib/prisma");
    });
});
