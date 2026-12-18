import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
    discoverCompiledDofus,
    formatDofusSyncReport,
    planDofusSync,
    type DofusSyncPlan,
    type DofusSyncSnapshot,
    type RawCompiledFile,
} from "@/lib/dofus-sync";

/**
 * L3 — synchronisation Dofus NON DESTRUCTIVE.
 * Le planner est pur : on applique ses opérations à un snapshot en mémoire pour
 * rejouer un deuxième passage, un renommage, une entrée absente ou un déplacement.
 */

const item = (slug: string, name: string) => ({
    slug,
    name,
    nameShort: name.replace(/^Dofus\s+/, ""),
    element: "Émeraude",
    rarity: "PRIMORDIAL",
    isPrimordial: true,
    isSylvestreReq: false,
    isMeta: false,
    bonusSummary: null,
    levelRecommended: 100,
    imageUrl: `/assets/${slug}.png`,
    color: "#10b981",
    displayOrder: 1,
    description: `Description ${name}`,
    successName: `Succès ${name}`,
    filterCategory: "PRIMORDIAL",
});

const entry = (name: string, dofusdbId: number | null, extra: Record<string, unknown> = {}) => ({
    name,
    dofusdbId,
    stepOrder: 0,
    zone: null,
    npcName: null,
    npcSubArea: null,
    coords: null,
    isDungeon: false,
    itemsRequired: [],
    dungeonsRequired: [],
    objectives: [],
    requirements: [],
    isSynergyCandidate: false,
    externalRef: null,
    ...extra,
});

const chain = (
    sectionType: string,
    sectionName: string,
    chainOrder: number,
    entries: Record<string, unknown>[],
) => ({
    sectionType,
    sectionName,
    chainOrder,
    description: null,
    entries,
});

function baseItemsJson() {
    return [
        item("emeraude", "Dofus Émeraude"),
        item("dofoozbz", "Dofoozbz"),
    ];
}

function baseCompiledFiles(): RawCompiledFile[] {
    return [
        {
            fileName: "emeraude-compiled.json",
            raw: {
                dofus: "emeraude",
                chains: [
                    chain("PREREQUISITE", "Préliminaires", 0, [
                        entry("Prérequis A", 1460, { stepOrder: 0 }),
                    ]),
                    chain("MAIN_CHAIN", "Vert Émeraude", 1, [
                        entry("Quête 1", 2001, { stepOrder: 0 }),
                        entry("Quête 2", 2002, { stepOrder: 1 }),
                    ]),
                ],
            },
        },
        {
            fileName: "dofoozbz-compiled.json",
            raw: {
                dofus: "dofoozbz",
                chains: [
                    chain("MAIN_CHAIN", "Question d'équilibre", 0, [
                        entry("Buzz 1", null, { stepOrder: 0 }),
                        entry("Buzz 2", null, { stepOrder: 1 }),
                    ]),
                ],
            },
        },
        {
            fileName: "oriente-compiled.json",
            raw: { dofus: "oriente", chains: [] },
        },
    ];
}

const emptySnapshot = (): DofusSyncSnapshot => ({ items: [], chains: [], entries: [] });
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function applyPlan(snapshot: DofusSyncSnapshot, plan: DofusSyncPlan, itemsJson: unknown[]): DofusSyncSnapshot {
    const next = clone(snapshot);
    next.progressByEntryId = { ...(snapshot.progressByEntryId ?? {}) };
    const itemIdBySlug = new Map(next.items.map((row) => [row.slug, row.id] as const));

    for (const op of plan.itemOps) {
        if (op.action === "create") {
            const id = `item-${op.slug}`;
            next.items.push({ id, slug: op.slug, ...op.data });
            itemIdBySlug.set(op.slug, id);
        } else if (op.action === "update") {
            const row = next.items.find((candidate) => candidate.id === op.existingId);
            if (row) Object.assign(row, op.data);
        }
    }

    const chainIdByKey = new Map<string, string>();
    for (const op of plan.chainOps) {
        const dofusId = itemIdBySlug.get(op.dofusSlug)!;
        if (op.action === "create") {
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
            if (row) Object.assign(row, op.data, { chainId });
            if (op.moved) {
                const updated = next.entries.find((candidate) => candidate.id === op.id);
                if (updated) updated.chainId = chainId;
            }
        }
    }

    // Les itemsJson ne servent qu'à garder le snapshot lisible côté test.
    void itemsJson;
    return next;
}

describe("dofus-sync — découverte des fichiers compilés", () => {
    it("découvre par le champ dofus avec repli sur le nom de fichier", () => {
        const discovery = discoverCompiledDofus([
            { fileName: "zeta-compiled.json", raw: { chains: [] } },
            { fileName: "emeraude-compiled.json", raw: { dofus: "emeraude", chains: [] } },
            { fileName: "dofus-items.json", raw: [] },
            { fileName: "bad-compiled.json", raw: null, parseError: "Unexpected token" },
        ]);
        expect(discovery.compiled.map((file) => file.slug)).toEqual(["emeraude", "zeta"]);
        expect(discovery.invalidFiles).toEqual([
            { fileName: "bad-compiled.json", reason: "JSON invalide : Unexpected token" },
        ]);
    });

    it("données réelles : 30 fichiers compilés, 3 sans DofusItem ignorés, 31 Dofus synchronisés", () => {
        const dir = path.join(process.cwd(), "prisma/seed-data/dofus-quests");
        const itemsJson = JSON.parse(readFileSync(path.join(dir, "dofus-items.json"), "utf8")) as {
            slug: string;
        }[];
        const files: RawCompiledFile[] = readdirSync(dir)
            .filter((fileName) => fileName.endsWith("-compiled.json"))
            .map((fileName) => ({
                fileName,
                raw: JSON.parse(readFileSync(path.join(dir, fileName), "utf8")),
            }));
        const declared = new Set(itemsJson.map((row) => row.slug));
        let expectedChains = 0;
        let expectedEntries = 0;
        for (const file of files) {
            const raw = file.raw as { dofus?: string; chains: { entries: unknown[] }[] };
            if (!raw.dofus || !declared.has(raw.dofus)) continue;
            expectedChains += raw.chains.length;
            expectedEntries += raw.chains.reduce((total, section) => total + section.entries.length, 0);
        }
        const plan = planDofusSync({ compiledFiles: files, itemsJson, snapshot: emptySnapshot() });
        expect(plan.report.invalidFiles).toEqual([]);
        expect(plan.report.duplicateCompiledSlugs).toEqual([]);
        expect(plan.report.unmatchedCompiledSlugs).toEqual(["argent", "argent-scint", "veilleurs"]);
        expect(plan.report.items.created).toBe(31);
        expect(plan.report.chains.created).toBe(expectedChains);
        expect(plan.report.entries.created).toBe(expectedEntries);
        expect(plan.report.operations).toBe(31 + expectedChains + expectedEntries);
    });
});

describe("dofus-sync — plan non destructif", () => {
    it("premier passage : crée tout, ignore les fichiers sans DofusItem et conserve les inconnus", () => {
        const snapshot = emptySnapshot();
        snapshot.items.push({ id: "ghost-1", slug: "ancien" });
        const plan = planDofusSync({
            compiledFiles: baseCompiledFiles(),
            itemsJson: baseItemsJson(),
            snapshot,
            dryRun: true,
        });

        expect(plan.report.dryRun).toBe(true);
        expect(plan.report.items).toEqual({ total: 2, created: 2, updated: 0, unchanged: 0 });
        expect(plan.report.chains).toEqual({ created: 3, updated: 0, unchanged: 0 });
        expect(plan.report.entries).toEqual({ created: 5, updated: 0, unchanged: 0, moved: 0, absent: 0 });
        expect(plan.report.operations).toBe(10);
        expect(plan.report.unmatchedCompiledSlugs).toEqual(["oriente"]);
        expect(plan.report.ghostItemsPreserved).toEqual(["ancien"]);
        expect(plan.entryOps.find((op) => op.data.name === "Prérequis A")?.id).toBe(
            "emeraude-preliminaires-1460",
        );
        expect(plan.entryOps.find((op) => op.data.name === "Buzz 1")?.id).toBe(
            "dofoozbz-question-d-equilibre-buzz-1",
        );
        expect(formatDofusSyncReport(plan.report)).toContain("Mode : dry-run (aucune écriture)");
    });

    it("deuxième passage : 0 changement, ids et progression conservés", () => {
        const itemsJson = baseItemsJson();
        const snapshot1 = applyPlan(
            emptySnapshot(),
            planDofusSync({ compiledFiles: baseCompiledFiles(), itemsJson, snapshot: emptySnapshot() }),
            itemsJson,
        );
        const boiteId = snapshot1.entries.find((row) => row.name === "Quête 1")!.id;
        snapshot1.progressByEntryId = { [boiteId]: 3 };

        const plan2 = planDofusSync({ compiledFiles: baseCompiledFiles(), itemsJson, snapshot: snapshot1 });
        expect(plan2.report.items).toEqual({ total: 2, created: 0, updated: 0, unchanged: 2 });
        expect(plan2.report.chains).toEqual({ created: 0, updated: 0, unchanged: 3 });
        expect(plan2.report.entries).toEqual({ created: 0, updated: 0, unchanged: 5, moved: 0, absent: 0 });
        expect(plan2.report.operations).toBe(0);
        expect(plan2.report.progressRowsAffected).toBe(3);

        const snapshot2 = applyPlan(snapshot1, plan2, itemsJson);
        expect(snapshot2.entries.map((row) => row.id)).toEqual(snapshot1.entries.map((row) => row.id));
        expect(snapshot2.progressByEntryId).toEqual({ [boiteId]: 3 });
    });

    it("renommage : met à jour la même entrée sans doublon", () => {
        const itemsJson = baseItemsJson();
        const snapshot1 = applyPlan(
            emptySnapshot(),
            planDofusSync({ compiledFiles: baseCompiledFiles(), itemsJson, snapshot: emptySnapshot() }),
            itemsJson,
        );
        const before = snapshot1.entries.map((row) => ({ id: row.id, name: row.name }));
        const compiled = clone(baseCompiledFiles());
        const emeraude = compiled.find((file) => file.fileName === "emeraude-compiled.json")!.raw as any;
        emeraude.chains[1].entries[0].name = "Quête 1 renommée";
        const dofoozbz = compiled.find((file) => file.fileName === "dofoozbz-compiled.json")!.raw as any;
        dofoozbz.chains[0].entries[0].name = "Buzz 1 renommé";

        const plan = planDofusSync({ compiledFiles: compiled, itemsJson, snapshot: snapshot1 });
        expect(plan.report.entries).toEqual({ created: 0, updated: 2, unchanged: 3, moved: 0, absent: 0 });
        expect(plan.report.operations).toBe(2);
        const ops = plan.entryOps.filter((op) => op.action === "update");
        expect(ops.map((op) => op.id).sort()).toEqual(
            [before.find((row) => row.name === "Quête 1")!.id, before.find((row) => row.name === "Buzz 1")!.id].sort(),
        );

        const snapshot2 = applyPlan(snapshot1, plan, itemsJson);
        expect(snapshot2.entries).toHaveLength(before.length);
        expect(snapshot2.entries.find((row) => row.id === ops[0].id)?.name).toBe(ops[0].data.name);
    });

    it("entrée absente : conservée en base et listée dans le rapport", () => {
        const itemsJson = baseItemsJson();
        const snapshot1 = applyPlan(
            emptySnapshot(),
            planDofusSync({ compiledFiles: baseCompiledFiles(), itemsJson, snapshot: emptySnapshot() }),
            itemsJson,
        );
        const quete2 = snapshot1.entries.find((row) => row.name === "Quête 2")!;
        const compiled = clone(baseCompiledFiles());
        const emeraude = compiled.find((file) => file.fileName === "emeraude-compiled.json")!.raw as any;
        emeraude.chains[1].entries.pop();

        const plan = planDofusSync({ compiledFiles: compiled, itemsJson, snapshot: snapshot1 });
        expect(plan.report.entries).toEqual({ created: 0, updated: 0, unchanged: 4, moved: 0, absent: 1 });
        expect(plan.report.absentEntries).toEqual([
            { dofusSlug: "emeraude", entryId: quete2.id, name: "Quête 2", chainId: quete2.chainId },
        ]);
        expect(plan.entryOps.some((op) => (op.action as string) === "delete")).toBe(false);

        const snapshot2 = applyPlan(snapshot1, plan, itemsJson);
        expect(snapshot2.entries.find((row) => row.id === quete2.id)).toBeTruthy();
        expect(snapshot2.entries).toHaveLength(5);
    });

    it("déplacement de chaîne : crée la nouvelle, garde l'ancienne, déplace les entrées par id", () => {
        const itemsJson = baseItemsJson();
        const snapshot1 = applyPlan(
            emptySnapshot(),
            planDofusSync({ compiledFiles: baseCompiledFiles(), itemsJson, snapshot: emptySnapshot() }),
            itemsJson,
        );
        const oldChainId = snapshot1.chains.find((row) => row.sectionName === "Vert Émeraude")!.id;
        const oldIds = snapshot1.entries.filter((row) => row.chainId === oldChainId).map((row) => row.id);
        const compiled = clone(baseCompiledFiles());
        const emeraude = compiled.find((file) => file.fileName === "emeraude-compiled.json")!.raw as any;
        emeraude.chains[1].sectionName = "Vert Émeraude bis";

        const plan = planDofusSync({ compiledFiles: compiled, itemsJson, snapshot: snapshot1 });
        expect(plan.report.chains).toEqual({ created: 1, updated: 0, unchanged: 2 });
        expect(plan.report.entries).toEqual({ created: 0, updated: 2, unchanged: 3, moved: 2, absent: 0 });
        expect(plan.report.operations).toBe(3);

        const snapshot2 = applyPlan(snapshot1, plan, itemsJson);
        expect(snapshot2.chains.some((row) => row.id === oldChainId)).toBe(true);
        expect(snapshot2.entries.filter((row) => oldIds.includes(row.id)).every((row) => row.chainId !== oldChainId)).toBe(
            true,
        );

        const plan2 = planDofusSync({ compiledFiles: compiled, itemsJson, snapshot: snapshot2 });
        expect(plan2.report.operations).toBe(0);
        expect(plan2.report.entries).toEqual({ created: 0, updated: 0, unchanged: 5, moved: 0, absent: 0 });
    });

    it("succès conteneur : poids 0, id stable et parentEntryId résolu par parentName", () => {
        const itemsJson = [item("dokille", "Dokille")];
        const compiled: RawCompiledFile[] = [
            {
                fileName: "dokille-compiled.json",
                raw: {
                    dofus: "dokille",
                    chains: [
                        chain("MAIN_CHAIN", "Dokille", 0, [
                            entry("Succès parent", 900, { stepOrder: 0, entryKind: "ACHIEVEMENT" }),
                            entry("Enfant", 901, { stepOrder: 1, parentName: "Succès parent" }),
                        ]),
                    ],
                },
            },
        ];
        const plan = planDofusSync({ compiledFiles: compiled, itemsJson, snapshot: emptySnapshot() });
        const parent = plan.entryOps.find((op) => op.data.name === "Succès parent")!;
        const child = plan.entryOps.find((op) => op.data.name === "Enfant")!;
        expect(parent.id).toMatch(/-ach$/);
        expect(parent.data.weight).toBe(0);
        expect(parent.data.entryKind).toBe("ACHIEVEMENT");
        expect(child.data.weight).toBe(1);
        expect(child.data.parentEntryId).toBe(parent.id);
    });
});

describe("dofus-sync — garde-fous de livraison", () => {
    const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

    it("le service ne supprime jamais et n'écrit jamais la progression joueur", () => {
        const service = read("src/server/dofus-sync-service.ts");
        expect(service).not.toMatch(/\.deleteMany\s*\(|\.delete\s*\(/);
        expect(service).not.toMatch(/playerDofusQuestProgress\.(create|update|upsert|delete)/);
        expect(service).toContain("$transaction");
        expect(service).toContain("DOFUS_SYNC_MAX_OPERATIONS");
        expect(service).toContain("apply === true");
    });

    it("le script CLI est en dry-run par défaut et --apply explicite", () => {
        const script = read("scripts/seed-argent-tree.ts");
        expect(script).toContain("let apply = false");
        expect(script).toContain('arg === "--apply"');
        expect(script).not.toMatch(/\bdeleteMany\b/);
        expect(script).toContain("runDofusSync({ apply, dofusSlug })");
    });

    it("l'action serveur est protégée, limitée, auditée et sans l'ancien seed destructeur", () => {
        const actions = read("src/server/actions/dofus-quest-actions.ts");
        expect(actions).toContain("export async function syncDofusFromCompiled");
        expect(actions).toContain('canAccessBrick("game-data-quetes")');
        expect(actions).toContain("GOD_DOFUSDEX_SYNC");
        expect(actions).toContain("apply: true");
        expect(actions).not.toContain("Deleting ghost item");
        expect(actions).not.toContain("dofusQuestChain.deleteMany");
        expect(actions).toContain("const apply = parsed.data.apply === true");
        const adminActions = read("src/server/actions/dofus-quest-admin-actions.ts");
        expect(adminActions).toContain('["tsx", "scripts/seed-argent-tree.ts", `--dofus=${slug}`, "--apply"]');
        expect(adminActions).not.toMatch(/\bexec\s*\(/);
    });
});
