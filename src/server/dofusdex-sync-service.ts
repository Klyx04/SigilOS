/**
 * Exécution de l'import DofusDex ISO (L4).
 *
 * - lecture : `public/game-data/dofusdex.json` (client) ;
 * - planification pure : `src/lib/dofusdex.ts` ;
 * - `apply: true` seulement : transaction unique, plafond d'opérations ;
 * - aucun `delete` / `deleteMany`, aucune écriture sur `PlayerDofusQuestProgress`.
 */
import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import {
    DOFUSDEX_DATA_PATH,
    DOFUSDEX_SYNC_MAX_OPERATIONS,
    DofusDexValidationError,
    planDofusDexImport,
    type DofusDexDungeonRow,
    type DofusDexEntryData,
    type DofusDexExistingChain,
    type DofusDexExistingEntry,
    type DofusDexPreviewDofus,
    type DofusDexSyncReport,
} from "@/lib/dofusdex";
import {
    DOFUS_ITEMS_FILE,
    DOFUS_QUEST_DATA_DIR,
    normalizeDofusItems,
} from "@/lib/dofus-sync";

export interface DofusDexSyncResult {
    report: DofusDexSyncReport;
    preview: DofusDexPreviewDofus[];
}

function jsonColumn(value: unknown): unknown {
    return value === null || value === undefined ? Prisma.DbNull : value;
}

function entryWriteData(data: DofusDexEntryData, chainId: string) {
    const write: Record<string, unknown> = { ...data, chainId };
    if (Object.prototype.hasOwnProperty.call(data, "requirements")) {
        write.requirements = jsonColumn(data.requirements);
    }
    if (Object.prototype.hasOwnProperty.call(data, "objectives")) {
        write.objectives = jsonColumn(data.objectives);
    }
    if (Object.prototype.hasOwnProperty.call(data, "dungeonsRequired")) {
        write.dungeonsRequired = jsonColumn(data.dungeonsRequired);
    }
    return write;
}

export async function runDofusDexSync(
    options: { apply?: boolean; dexPath?: string } = {},
): Promise<DofusDexSyncResult> {
    const apply = options.apply === true;
    const dexPath = options.dexPath ?? path.join(process.cwd(), DOFUSDEX_DATA_PATH);
    let dexRaw: unknown;
    try {
        dexRaw = JSON.parse(fs.readFileSync(dexPath, "utf-8"));
    } catch (error) {
        throw new DofusDexValidationError(
            `Impossible de lire ${DOFUSDEX_DATA_PATH} : ${error instanceof Error ? error.message : String(error)}`,
        );
    }

    const [items, chains, entries, dungeons, progressRows] = await Promise.all([
        db.dofusItem.findMany({ select: { id: true, slug: true, name: true } }),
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
        db.dungeon.findMany({
            select: {
                id: true,
                slug: true,
                name: true,
                bossName: true,
                level: true,
                imageUrl: true,
                dofusdbId: true,
            },
        }),
        db.playerDofusQuestProgress.findMany({ select: { questId: true } }),
    ]);

    const itemsJsonPath = path.join(process.cwd(), DOFUS_QUEST_DATA_DIR, DOFUS_ITEMS_FILE);
    const declaredItems = normalizeDofusItems(JSON.parse(fs.readFileSync(itemsJsonPath, "utf-8")));
    const existingSlugs = new Set(items.map((item) => item.slug));
    const missingItems = declaredItems.filter((item) => !existingSlugs.has(item.slug));
    const snapshotItems = [
        ...items,
        ...missingItems.map((item) => ({
            id: `virtual-${item.slug}`,
            slug: item.slug,
            name: item.data.name,
        })),
    ];

    const progressByEntryId: Record<string, number> = {};
    for (const row of progressRows) {
        progressByEntryId[row.questId] = (progressByEntryId[row.questId] ?? 0) + 1;
    }

    const plan = planDofusDexImport({
        dexRaw,
        snapshot: {
            items: snapshotItems,
            chains: chains as DofusDexExistingChain[],
            entries: entries as unknown as DofusDexExistingEntry[],
            dungeons: dungeons as DofusDexDungeonRow[],
            progressByEntryId,
        },
        dryRun: !apply,
    });

    if (!apply) {
        return { report: plan.report, preview: plan.preview };
    }
    if (plan.report.operations > DOFUSDEX_SYNC_MAX_OPERATIONS) {
        throw new DofusDexValidationError(
            `Plafond dépassé : ${plan.report.operations} opérations > ${DOFUSDEX_SYNC_MAX_OPERATIONS}. Aucune écriture.`,
        );
    }

    const chainIdByKey = new Map<string, string>();
    const itemIdBySlug = new Map(snapshotItems.map((item) => [item.slug, item.id] as const));

    await db.$transaction(
        async (tx) => {
            const client = tx as unknown as Record<string, any>;
            for (const item of missingItems) {
                const created = await client.dofusItem.create({
                    data: { slug: item.slug, ...item.data },
                });
                itemIdBySlug.set(item.slug, created.id as string);
            }
            for (const op of plan.chainOps) {
                if (op.action === "create") {
                    const dofusId = itemIdBySlug.get(op.dofusSlug);
                    if (!dofusId) throw new Error(`DofusItem introuvable : ${op.dofusSlug}`);
                    const created = await client.dofusQuestChain.create({
                        data: { dofusId, ...op.data },
                    });
                    chainIdByKey.set(op.key, created.id as string);
                } else {
                    chainIdByKey.set(op.key, op.existingId as string);
                    if (op.action === "update") {
                        await client.dofusQuestChain.update({
                            where: { id: op.existingId },
                            data: op.data,
                        });
                    }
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

    return { report: plan.report, preview: plan.preview };
}
