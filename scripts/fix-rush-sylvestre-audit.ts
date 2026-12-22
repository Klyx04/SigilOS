#!/usr/bin/env -S npx tsx
/**
 * Corrige les **données du guide Rush Sylvestre** après l'audit exhaustif du
 * 22/12/2026 (client 3.8.4.9 + Dofusyelle / Ganymède / Tougli), corrigé après
 * revue : le Dofus Argenté n'est requis qu'en objet et `2051` est hors route.
 *
 * 1) Audit (`planRushSylvestreAuditFix`) :
 *    · ajoute `2566 Patt patrouille` (quête de classe Bellaphone) et `651 Les rescapés de Frigost` ;
 *    · restaure les 6 quêtes Frigost nécessaires à 649/650 (`614`, `577-579`, `628-629`) ;
 *    · retire 21 quêtes non nécessaires et 3 doublons (`1962`, `2424`, `2122`) ;
 *    · retire 2 prérequis obsolètes et conserve 24 prérequis.
 * 2) Restructuration (`planRushSylvestreStructureFix`) :
 *    · fusionne les fragments Tougli (Eliocalypse, Servitude, Six sur six, Ocre) ;
 *    · renomme les blocs et remplace les « Route Sylvestre — partie 1..6 » par
 *      de vrais chapitres ; « Dofus des Veilleurs » devient « Prérequis Ivoire & Ébène » ;
 *    · migre la progression des séquences déplacées via `planRushProgressMove`.
 *
 * **Dry-run par défaut** : aucune écriture sans `--apply`. Idempotent : un second
 * passage ne trouve plus aucune correction.
 *
 * Usage (local) :
 *   npx -y tsx scripts/fix-rush-sylvestre-audit.ts
 *   npx -y tsx scripts/fix-rush-sylvestre-audit.ts --apply
 */
import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  planRushSylvestreAuditFix,
  type RushAuditBlock,
  type RushAuditTag,
} from "../src/lib/rush-sylvestre-audit-fix";
import {
  planRushSylvestreStructureFix,
  type RushStructureBlock,
  type RushStructureSequenceMove,
} from "../src/lib/rush-sylvestre-structure-fix";
import { pendingSequenceId, resolvePendingSequenceIds } from "../src/lib/rush-added-quests-fix";
import {
  planRushProgressMove,
  rushContentSequenceIds,
} from "../src/lib/rush-progress-move";

const APPLY = process.argv.includes("--apply");

const cleanEnv = (value: string | undefined) =>
  value ? value.replace(/^['"]|['"]$/g, "").trim() : "";

function connectionString(): string {
  if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL requis en production (aucun fallback bêta).");
  }
  if (process.env.DATABASE_URL) return cleanEnv(process.env.DATABASE_URL);
  const user = cleanEnv(process.env.POSTGRES_USER) || "sigiluser";
  const password = encodeURIComponent(cleanEnv(process.env.POSTGRES_PASSWORD));
  const database = cleanEnv(process.env.POSTGRES_DB) || "sigilos";
  const host = process.env.DB_HOST || (process.env.NODE_ENV === "production" ? "db-beta" : "localhost");
  const port = process.env.DB_PORT || "5432";
  const scheme = "postgres" + "ql://";
  return `${scheme}${encodeURIComponent(user)}:${password}@${host}:${port}/${database}?schema=public`;
}

function jsonStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

type FullAuditBlock = RushAuditBlock & {
  chapter: number;
  chapterLabel: string;
  description: string | null;
  type: string;
  dofusId: string | null;
  tips: string | null;
  children: Array<{ id: string; title: string; position: number; order: number }>;
};

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: connectionString() });
  const db = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    const guide = await db.optimizedGuide.findUnique({
      where: { slug: "rush-sylvestre" },
      include: {
        milestones: {
          orderBy: { order: "asc" },
          include: {
            sequences: { orderBy: { order: "asc" } },
            children: { orderBy: { order: "asc" } },
          },
        },
      },
    });
    if (!guide) throw new Error("Guide rush-sylvestre introuvable.");
    if (!guide.isActive) throw new Error("Guide rush-sylvestre désactivé - écriture refusée.");

    const milestones = guide.milestones;
    const blocks: FullAuditBlock[] = milestones.map((milestone) => ({
      id: milestone.id,
      title: milestone.title,
      chapter: milestone.chapter,
      chapterLabel: milestone.chapterLabel,
      description: milestone.description ?? null,
      type: milestone.type,
      dofusId: milestone.dofusId ?? null,
      tips: milestone.tips ?? null,
      children: milestone.children.map((child) => ({
        id: child.id,
        title: child.title,
        position: child.position,
        order: child.order,
      })),
      sequences: milestone.sequences.map((sequence) => ({
        id: sequence.id,
        milestoneId: sequence.milestoneId,
        order: sequence.order,
        subGuideName: sequence.subGuideName,
        subGuideRef: sequence.subGuideRef,
        questDbIds: sequence.questDbIds ?? [],
        alignReq: sequence.alignReq,
        alignOrderCode: sequence.alignOrderCode,
        alignLevelReq: sequence.alignLevelReq,
        classReq: sequence.classReq,
        mapPositions: sequence.mapPositions,
        activityTags: sequence.activityTags,
        tips: sequence.tips,
        note: sequence.note,
        dofusdbUrl: sequence.dofusdbUrl,
        dofuspourlesnoobsUrl: sequence.dofuspourlesnoobsUrl,
        dungeonId: sequence.dungeonId,
        dungeonIds: sequence.dungeonIds ?? [],
        isOptional: sequence.isOptional,
        isPartial: sequence.isPartial,
        isPublished: sequence.isPublished,
      })),
    }));

    const plan = planRushSylvestreAuditFix({ blocks });
    const sequenceCount = blocks.reduce((sum, block) => sum + block.sequences.length, 0);
    console.log(
      `\n${APPLY ? "[APPLY]" : "[DRY-RUN]"} Guide « ${guide.name} » — ${blocks.length} blocs / ${sequenceCount} séquences`
    );

    if (plan.issues.length > 0) {
      console.log(`\n✗ ${plan.issues.length} anomalie(s) bloquante(s) — aucune écriture :`);
      for (const issue of plan.issues) console.log(`  - ${issue}`);
      process.exitCode = 1;
      return;
    }

    // État post-audit simulé en mémoire pour calculer la restructuration.
    const removedSequenceIds = new Set(plan.removals.map((r) => r.sequenceId));
    const auditUpdatesById = new Map(plan.updates.map((u) => [u.id, u]));
    const createdByBlockId = new Map<string, typeof plan.creates>();
    for (const create of plan.creates) {
      const list = createdByBlockId.get(create.data.milestoneId) ?? [];
      list.push(create);
      createdByBlockId.set(create.data.milestoneId, list);
    }
    const postAuditBlocks: RushStructureBlock[] = blocks.map((block) => {
      const sequences = block.sequences
        .filter((sequence) => !removedSequenceIds.has(sequence.id))
        .map((sequence) => {
          const update = auditUpdatesById.get(sequence.id);
          return {
            id: sequence.id,
            order: update?.data.order ?? sequence.order,
            questDbIds: sequence.questDbIds.map(Number),
            isSuccess: (sequence.activityTags as Array<{ type?: string }> | null)?.some(
              (tag) => tag.type === "succes"
            ) ?? false,
            activityTags: sequence.activityTags,
          };
        });
      for (const create of createdByBlockId.get(block.id) ?? []) {
        sequences.push({
          id: pendingSequenceId(create.questDbId),
          order: create.order,
          questDbIds: create.data.questDbIds.map(Number),
          isSuccess: false,
          activityTags: create.data.activityTags,
        });
      }
      sequences.sort((a, b) => a.order - b.order);
      return {
        id: block.id,
        title: block.title,
        order: milestones.find((m) => m.id === block.id)!.order,
        chapter: block.chapter,
        chapterLabel: block.chapterLabel,
        description: block.description,
        type: block.type,
        dofusId: block.dofusId,
        tips: block.tips,
        children: block.children,
        sequences,
      };
    });
    const structure = planRushSylvestreStructureFix({ blocks: postAuditBlocks });
    if (structure.issues.length > 0) {
      console.log(`\n✗ ${structure.issues.length} anomalie(s) de restructuration — aucune écriture :`);
      for (const issue of structure.issues) console.log(`  - ${issue}`);
      process.exitCode = 1;
      return;
    }

    const finalBlockCount =
      milestones.length - structure.blockDeletes.length + structure.blockCreates.length;
    const finalSequenceCount = sequenceCount - plan.removals.length + plan.creates.length;

    console.log(
      `\n${plan.removals.length} suppression(s), ${plan.creates.length} création(s), ${plan.updates.length} mise(s) à jour :`
    );
    for (const removal of plan.removals) {
      console.log(
        `  ${APPLY ? "-" : "[DRY]"} retirer « ${removal.name} » (${removal.questDbIds.join(",")}) — bloc « ${removal.blockTitle} » [${removal.reason}]`
      );
    }
    for (const create of plan.creates) {
      console.log(
        `  ${APPLY ? "+" : "[DRY]"} créer « ${create.name} » (${create.questDbId}) — bloc « ${create.blockTitle} » — ordre ${create.order}`
      );
    }
    for (const update of plan.updates) {
      console.log(
        `  ${APPLY ? "+" : "[DRY]"} ~ « ${update.name} » (${update.questDbIds.join(",")}) — bloc « ${update.blockTitle} » — ${update.changes.join(" ; ")}`
      );
    }

    console.log(
      `\nRestructuration : ${structure.blockUpdates.length} bloc(s) mis à jour, ${structure.blockDeletes.length} fusionné(s)/supprimé(s), ${structure.blockCreates.length} créé(s), ${structure.sequenceMoves.length} séquence(s) déplacée(s), ${structure.sequenceOrderUpdates.length} ordre(s) ajusté(s), ${structure.childMoves.length} sous-bloc(s) déplacé(s)`
    );
    for (const update of structure.blockUpdates) {
      console.log(`  ${APPLY ? "~" : "[DRY]"} ~ bloc « ${update.name} » — ${update.changes.join(" ; ")}`);
    }
    for (const del of structure.blockDeletes) {
      console.log(`  ${APPLY ? "-" : "[DRY]"} - bloc « ${del.title} » (fusionné)`);
    }
    for (const create of structure.blockCreates) {
      console.log(`  ${APPLY ? "+" : "[DRY]"} + bloc « ${create.title} » (${create.type})`);
    }
    const movesByTarget = new Map<string, number>();
    for (const move of structure.sequenceMoves) {
      movesByTarget.set(
        move.toMilestoneTitle,
        (movesByTarget.get(move.toMilestoneTitle) ?? 0) + 1
      );
    }
    for (const [title, count] of movesByTarget) {
      console.log(`  ${APPLY ? "→" : "[DRY]"} → ${count} séquence(s) vers « ${title} »`);
    }
    for (const move of structure.childMoves) {
      console.log(
        `  ${APPLY ? "→" : "[DRY]"} → sous-bloc « ${move.childTitle} » rattaché au bloc cible (fin de bloc)`
      );
    }
    console.log(
      `\nCible : ${finalBlockCount} blocs / ${finalSequenceCount} séquences (actuel : ${milestones.length} blocs / ${sequenceCount} séquences).`
    );

    if (plan.noop && structure.noop) {
      console.log("✅ Aucune correction à faire (guide déjà à jour).");
      return;
    }
    if (!APPLY) {
      console.log("\nDry-run : aucune écriture. Relancer avec --apply pour appliquer.");
      return;
    }

    await db.$transaction(async (tx) => {
      const milestoneIds = new Set<string>();
      for (const block of blocks) milestoneIds.add(block.id);
      for (const create of plan.creates) milestoneIds.add(create.data.milestoneId);
      for (const update of structure.blockUpdates) milestoneIds.add(update.id);
      for (const move of structure.sequenceMoves) {
        milestoneIds.add(move.fromMilestoneId);
        milestoneIds.add(move.toMilestoneId);
      }
      for (const milestoneId of milestoneIds) {
        await tx.$queryRaw`SELECT id FROM "GuideMilestone" WHERE id = ${milestoneId} FOR UPDATE`;
      }

      // ── 1. Audit ────────────────────────────────────────────────────────────
      const createdIds = new Map<number, string>();
      for (const create of plan.creates) {
        const created = await tx.guideSequence.create({
          data: {
            milestoneId: create.data.milestoneId,
            order: create.data.order,
            subGuideRef: create.data.subGuideRef,
            subGuideName: create.data.subGuideName,
            questDbIds: create.data.questDbIds,
            mapPositions: create.data.mapPositions as Prisma.InputJsonValue,
            activityTags: create.data.activityTags as Prisma.InputJsonValue,
            ...(create.data.constraints != null
              ? { constraints: create.data.constraints as Prisma.InputJsonValue }
              : {}),
            tips: create.data.tips,
            note: create.data.note,
            dofusdbUrl: create.data.dofusdbUrl,
            dofuspourlesnoobsUrl: create.data.dofuspourlesnoobsUrl,
            alignReq: create.data.alignReq,
            alignOrderCode: create.data.alignOrderCode,
            alignLevelReq: create.data.alignLevelReq,
            classReq: create.data.classReq,
            dungeonId: create.data.dungeonId,
            dungeonIds: create.data.dungeonIds,
            isPartial: create.data.isPartial,
            isPublished: create.data.isPublished,
          },
        });
        createdIds.set(create.questDbId, created.id);
      }
      for (const create of plan.creates) {
        const createdId = createdIds.get(create.questDbId);
        if (!createdId) continue;
        const resolvedTags = resolvePendingSequenceIds(create.data.activityTags, createdIds) as RushAuditTag[];
        if (JSON.stringify(resolvedTags) !== JSON.stringify(create.data.activityTags)) {
          await tx.guideSequence.update({
            where: { id: createdId },
            data: { activityTags: resolvedTags as Prisma.InputJsonValue },
          });
        }
      }
      for (const update of plan.updates) {
        const data: Prisma.GuideSequenceUncheckedUpdateInput = {};
        if (update.data.order !== undefined) data.order = update.data.order;
        if (update.data.activityTags !== undefined) {
          const resolved = resolvePendingSequenceIds(
            update.data.activityTags,
            createdIds
          ) as RushAuditTag[];
          data.activityTags = resolved as Prisma.InputJsonValue;
        }
        await tx.guideSequence.update({ where: { id: update.id }, data });
      }
      if (plan.removals.length > 0) {
        await tx.guideSequence.deleteMany({
          where: { id: { in: plan.removals.map((removal) => removal.sequenceId) } },
        });
      }

      // ── 2. Restructuration ──────────────────────────────────────────────────
      const resolveSeqId = (id: string) =>
        id.startsWith("pending:")
          ? createdIds.get(Number(id.slice("pending:".length))) ?? id
          : id;

      for (const update of structure.blockUpdates) {
        await tx.guideMilestone.update({
          where: { id: update.id },
          data: update.data as Prisma.GuideMilestoneUpdateInput,
        });
      }
      for (const create of structure.blockCreates) {
        await tx.guideMilestone.create({
          data: {
            guideId: guide.id,
            title: create.title,
            type: create.type as Prisma.GuideMilestoneCreateInput["type"],
            chapter: create.chapter,
            chapterLabel: create.chapterLabel,
            description: create.description,
            order: create.order,
            tips: create.tips,
            dofusId: create.dofusId,
          },
        });
      }

      const movesByTargetId = new Map<string, RushStructureSequenceMove[]>();
      for (const move of structure.sequenceMoves) {
        const sequenceId = resolveSeqId(move.sequenceId);
        if (sequenceId.startsWith("pending:")) {
          throw new Error(`Séquence créée introuvable pour le déplacement : ${move.sequenceId}`);
        }
        const resolved = { ...move, sequenceId };
        const list = movesByTargetId.get(move.toMilestoneId) ?? [];
        list.push(resolved);
        movesByTargetId.set(move.toMilestoneId, list);
      }

      for (const [targetId, moves] of movesByTargetId) {
        const affectedMilestoneIds = [
          ...new Set([...moves.map((move) => move.fromMilestoneId), targetId]),
        ];
        const rows = await tx.guideSequence.findMany({
          where: { milestoneId: { in: affectedMilestoneIds } },
          select: { id: true, milestoneId: true, activityTags: true },
        });
        const movedIds = new Set(moves.map((move) => move.sequenceId));
        const sourceContentIdsAfter: Record<string, string[]> = {};
        for (const sourceId of affectedMilestoneIds) {
          if (sourceId === targetId) continue;
          sourceContentIdsAfter[sourceId] = rushContentSequenceIds(
            rows.filter((row) => row.milestoneId === sourceId && !movedIds.has(row.id))
          );
        }
        const targetContentIdsAfter = rushContentSequenceIds(
          rows.filter((row) => row.milestoneId === targetId || movedIds.has(row.id))
        );

        const playerRows = await tx.playerGuideProgress.findMany({
          where: { milestoneId: { in: affectedMilestoneIds } },
          select: {
            id: true,
            profileId: true,
            milestoneId: true,
            characterSlot: true,
            completedSteps: true,
            currentStep: true,
            isCompleted: true,
            completedAt: true,
          },
        });
        const publicRows = await tx.publicRushProgress.findMany({
          where: { guideId: "rush-sylvestre" },
          select: {
            id: true,
            completedMilestones: true,
            completedSteps: true,
            bookmarks: true,
            currentStep: true,
          },
        });
        const progressPlan = planRushProgressMove({
          moves: moves.map((move) => ({
            sequenceId: move.sequenceId,
            sourceMilestoneId: move.fromMilestoneId,
          })),
          targetMilestoneId: targetId,
          sourceContentIdsAfter,
          targetContentIdsAfter,
          playerRows: playerRows.map((row) => ({
            id: row.id,
            profileId: row.profileId,
            milestoneId: row.milestoneId,
            characterSlot: row.characterSlot,
            completedSteps: jsonStringArray(row.completedSteps),
            currentStep: row.currentStep,
            isCompleted: row.isCompleted,
            completedAt: row.completedAt,
          })),
          publicRows: publicRows.map((row) => {
            const stepsRaw = jsonRecord(row.completedSteps);
            const bookmarksRaw = jsonRecord(row.bookmarks);
            const completedSteps: Record<string, string[]> = {};
            for (const [key, value] of Object.entries(stepsRaw)) {
              completedSteps[key] = jsonStringArray(value);
            }
            const bookmarks: Record<string, string> = {};
            for (const [key, value] of Object.entries(bookmarksRaw)) {
              if (typeof value === "string" && value.length > 0) bookmarks[key] = value;
            }
            return {
              id: row.id,
              completedMilestones: jsonStringArray(row.completedMilestones),
              completedSteps,
              bookmarks,
              currentStep: row.currentStep,
            };
          }),
        });

        for (const change of progressPlan.playerChanges) {
          if (change.action === "create") {
            await tx.playerGuideProgress.create({
              data: {
                profileId: change.profileId,
                milestoneId: change.milestoneId,
                characterSlot: change.characterSlot,
                completedSteps: change.completedSteps,
                currentStep: change.currentStep,
                isCompleted: change.isCompleted,
                completedAt: change.completedAt,
              },
            });
          } else if (change.id) {
            await tx.playerGuideProgress.update({
              where: { id: change.id },
              data: {
                completedSteps: change.completedSteps,
                currentStep: change.currentStep,
                isCompleted: change.isCompleted,
                completedAt: change.completedAt,
              },
            });
          }
        }
        for (const change of progressPlan.publicChanges) {
          await tx.publicRushProgress.update({
            where: { id: change.id },
            data: {
              completedMilestones: change.completedMilestones,
              completedSteps: change.completedSteps,
              bookmarks: change.bookmarks,
              currentStep: change.currentStep,
            },
          });
        }

        for (const move of moves) {
          await tx.guideSequence.update({
            where: { id: move.sequenceId },
            data: { milestoneId: targetId, order: move.order },
          });
        }
      }

      for (const update of structure.sequenceOrderUpdates) {
        const sequenceId = resolveSeqId(update.sequenceId);
        if (sequenceId.startsWith("pending:")) {
          throw new Error(`Séquence créée introuvable pour l'ordre : ${update.sequenceId}`);
        }
        await tx.guideSequence.update({
          where: { id: sequenceId },
          data: { order: update.order },
        });
      }

      for (const move of structure.childMoves) {
        const moved = await tx.guideMilestoneChild.updateMany({
          where: { id: move.childId, milestoneId: move.fromMilestoneId },
          data: {
            milestoneId: move.toMilestoneId,
            position: move.position,
            order: move.order,
          },
        });
        if (moved.count !== 1) {
          throw new Error(`Sous-bloc introuvable ou déplacé : « ${move.childTitle} ».`);
        }
      }

      for (const deletion of structure.blockDeletes) {
        const remaining = await tx.guideSequence.count({
          where: { milestoneId: deletion.id },
        });
        if (remaining > 0) {
          throw new Error(`Bloc source non vide : « ${deletion.title} » (${remaining} séquences).`);
        }
        const remainingChildren = await tx.guideMilestoneChild.count({
          where: { milestoneId: deletion.id },
        });
        if (remainingChildren > 0) {
          throw new Error(
            `Bloc source avec sous-blocs non déplacés : « ${deletion.title} » (${remainingChildren}).`
          );
        }
        await tx.guideMilestone.delete({ where: { id: deletion.id } });
      }
    });

    console.log(
      `\n✅ Appliqué : ${plan.removals.length} suppression(s), ${plan.creates.length} création(s), ${plan.updates.length} mise(s) à jour, ${structure.blockUpdates.length} bloc(s) mis à jour, ${structure.blockDeletes.length} fusion(s), ${structure.blockCreates.length} création(s) de bloc, ${structure.sequenceMoves.length} déplacement(s).`
    );
  } finally {
    await db.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
