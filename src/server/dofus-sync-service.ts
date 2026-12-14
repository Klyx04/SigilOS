/**
 * Exécution de la synchronisation Dofus NON DESTRUCTIVE (L3).
 *
 * - lecture disque : `dofus-items.json` + découverte des `*-compiled.json` ;
 * - planification pure : `src/lib/dofus-sync.ts` ;
 * - `apply: true` seulement : transaction unique, plafond d'opérations ;
 * - aucun `delete` / `deleteMany`, aucune écriture sur `PlayerDofusQuestProgress`.
 */
import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import {
    DOFUS_COMPILED_SUFFIX,
    DOFUS_ITEMS_FILE,
    DOFUS_QUEST_DATA_DIR,
    DOFUS_SYNC_MAX_OPERATIONS,
    DofusSyncValidationError,
    discoverCompiledDofus,
    normalizeDofusItems,
    planDofusSync,
    type DofusEntryManagedData,
    type DofusSyncReport,
    type RawCompiledFile,
    type SyncExistingChain,
    type SyncExistingEntry,
    type SyncExistingItem,
} from "@/lib/dofus-sync";

function jsonColumn(value: unknown): unknown {
    return value === null || value === undefined ? Prisma.DbNull : value;
}

function entryWriteData(data: DofusEntryManagedData, chainId: string) {
    return {
        ...data,
        chainId,
        requirements: jsonColumn(data.requirements),
        itemsRequired: jsonColumn(data.itemsRequired),
        dungeonsRequired: jsonColumn(data.dungeonsRequired),
        objectives: jsonColumn(data.objectives),
        coords: jsonColumn(data.coords),
    };
}

function readSources(dataDir: string): { itemsJson: unknown; rawFiles: RawCompiledFile[] } {
    const itemsPath = path.join(dataDir, DOFUS_ITEMS_FILE);
    const itemsJson: unknown = JSON.parse(fs.readFileSync(itemsPath, "utf-8"));
    const rawFiles: RawCompiledFile[] = fs
        .readdirSync(dataDir)
        .filter((fileName) => fileName.endsWith(DOFUS_COMPILED_SUFFIX))
        .sort()
        .map((fileName) => {
            try {
                return {
                    fileName,
                    raw: JSON.parse(fs.readFileSync(path.join(dataDir, fileName), "utf-8")),
                };
            } catch (error) {
                return {
                    fileName,
                    raw: null,
                    parseError: error instanceof Error ? error.message : String(error),
                };
            }
        });
    return { itemsJson, rawFiles };
}

export async function runDofusSync(
    options: { apply?: boolean; dofusSlug?: string | null; dataDir?: string } = {},
): Promise<DofusSyncReport> {
    const apply = options.apply === true;
    const only = options.dofusSlug?.trim() || null;
    const dataDir = options.dataDir ?? path.join(process.cwd(), DOFUS_QUEST_DATA_DIR);
    const { itemsJson, rawFiles } = readSources(dataDir);

    if (only) {
        const declared = normalizeDofusItems(itemsJson).map((item) => item.slug);
        if (!declared.includes(only)) {
            throw new DofusSyncValidationError(`Dofus absent de ${DOFUS_ITEMS_FILE} : ${only}`);
        }
        const discovery = discoverCompiledDofus(rawFiles);
        if (!discovery.compiled.some((file) => file.slug === only)) {
            throw new DofusSyncValidationError(`Aucun fichier compilé valide pour « ${only} »`);
        }
    }

    const [items, chains, entries, progressRows] = await Promise.all([
        db.dofusItem.findMany(),
        db.dofusQuestChain.findMany({
            select: {
                id: true,
                dofusId: true,
                sectionType: true,
                sectionName: true,
                description: true,
                chainOrder: true,
            },
        }),
        db.dofusQuestEntry.findMany(),
        db.playerDofusQuestProgress.findMany({ select: { questId: true } }),
    ]);

    const progressByEntryId: Record<string, number> = {};
    for (const row of progressRows) {
        progressByEntryId[row.questId] = (progressByEntryId[row.questId] ?? 0) + 1;
    }

    const plan = planDofusSync({
        compiledFiles: rawFiles,
        itemsJson,
        snapshot: {
            items: items as unknown as SyncExistingItem[],
            chains: chains as unknown as SyncExistingChain[],
            entries: entries as unknown as SyncExistingEntry[],
            progressByEntryId,
        },
        onlyDofusSlug: only,
        dryRun: !apply,
    });

    if (!apply) return plan.report;
    if (plan.report.operations > DOFUS_SYNC_MAX_OPERATIONS) {
        throw new DofusSyncValidationError(
            `Plafond dépassé : ${plan.report.operations} opérations > ${DOFUS_SYNC_MAX_OPERATIONS}. Aucune écriture.`,
        );
    }

    const itemIdBySlug = new Map(inputItemsBySlug(items));
    const chainIdByKey = new Map<string, string>();

    await db.$transaction(
        async (tx) => {
            const client = tx as unknown as Record<string, any>;

            for (const op of plan.itemOps) {
                if (op.action === "create") {
                    const created = await client.dofusItem.create({
                        data: { slug: op.slug, ...op.data },
                    });
                    itemIdBySlug.set(op.slug, created.id as string);
                } else if (op.action === "update") {
                    await client.dofusItem.update({
                        where: { id: op.existingId },
                        data: op.data,
                    });
                }
            }

            for (const op of plan.chainOps) {
                const dofusId = itemIdBySlug.get(op.dofusSlug);
                if (!dofusId) throw new Error(`DofusItem introuvable : ${op.dofusSlug}`);
                if (op.action === "create") {
                    const created = await client.dofusQuestChain.create({
                        data: { dofusId, ...op.data },
                    });
                    chainIdByKey.set(op.key, created.id as string);
                } else {
                    if (op.action === "update") {
                        await client.dofusQuestChain.update({
                            where: { id: op.existingId },
                            data: { ...op.data, dofusId },
                        });
                    }
                    chainIdByKey.set(op.key, op.existingId as string);
                }
            }

            for (const op of plan.entryOps) {
                const chainId = chainIdByKey.get(op.chainKey);
                if (!chainId) throw new Error(`Chaîne introuvable : ${op.chainKey}`);
                const data = entryWriteData(op.data, chainId);
                if (op.action === "create") {
                    await client.dofusQuestEntry.create({ data: { id: op.id, ...data } });
                } else if (op.action === "update") {
                    await client.dofusQuestEntry.update({ where: { id: op.id }, data });
                }
            }
        },
        { timeout: 60_000, maxWait: 10_000 },
    );

    return plan.report;
}

function inputItemsBySlug(
    items: { id: string; slug: string }[],
): [string, string][] {
    return items.map((item) => [item.slug, item.id]);
}
