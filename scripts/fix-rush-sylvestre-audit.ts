#!/usr/bin/env -S npx tsx
/**
 * Corrige les **données du guide Rush Sylvestre** après l'audit exhaustif du
 * 22/12/2026 (client 3.8.4.9 + Dofusyelle / Ganymède / Tougli), corrigé après
 * revue : le Dofus Argenté n'est requis qu'en objet et `2051` est hors route.
 *
 * Le plan pur vit dans `src/lib/rush-sylvestre-audit-fix.ts` (testé dans
 * `tests/unit/rush-sylvestre-audit-fix.test.ts`) :
 *  · ajoute `2566 Patt patrouille` (quête de classe Bellaphone) ;
 *  · retire 27 quêtes non nécessaires et 3 doublons (`1962`, `2424`, `2122`) ;
 *  · retire 2 prérequis obsolètes et conserve 24 prérequis (les liens
 *    « bloque une étape » ne sont pas des prérequis).
 *
 * **Dry-run par défaut** : aucune écriture sans `--apply`. Idempotent : un second
 * passage ne trouve plus aucune correction.
 *
 * Usage (local) :
 *   npx -y tsx scripts/fix-rush-sylvestre-audit.ts
 *   npx -y tsx scripts/fix-rush-sylvestre-audit.ts --apply
 *
 * Sur le VPS (bêta), lancer dans le conteneur **ops** (dépendances complètes) :
 *   docker compose ... run --rm -T ops-beta npx -y tsx scripts/fix-rush-sylvestre-audit.ts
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
import { resolvePendingSequenceIds } from "../src/lib/rush-added-quests-fix";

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

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: connectionString() });
  const db = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    const guide = await db.optimizedGuide.findUnique({
      where: { slug: "rush-sylvestre" },
      include: {
        milestones: {
          orderBy: { order: "asc" },
          include: { sequences: { orderBy: { order: "asc" } } },
        },
      },
    });
    if (!guide) throw new Error("Guide rush-sylvestre introuvable.");
    if (!guide.isActive) throw new Error("Guide rush-sylvestre désactivé - écriture refusée.");

    const blocks: RushAuditBlock[] = guide.milestones.map((milestone) => ({
      id: milestone.id,
      title: milestone.title,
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

    if (plan.noop) {
      console.log("✅ Aucune correction à faire (guide déjà à jour).");
      return;
    }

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

    if (!APPLY) {
      console.log("\nDry-run : aucune écriture. Relancer avec --apply pour appliquer.");
      return;
    }

    await db.$transaction(async (tx) => {
      const milestoneIds = new Set<string>();
      for (const block of blocks) milestoneIds.add(block.id);
      for (const create of plan.creates) milestoneIds.add(create.milestoneId);
      for (const milestoneId of milestoneIds) {
        await tx.$queryRaw`SELECT id FROM "GuideMilestone" WHERE id = ${milestoneId} FOR UPDATE`;
      }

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
    });

    console.log(
      `\n✅ Appliqué : ${plan.removals.length} suppression(s), ${plan.creates.length} création(s), ${plan.updates.length} mise(s) à jour.`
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
