#!/usr/bin/env -S npx tsx
/**
 * Corrige les **données des quêtes ajoutées** au Rush Sylvestre (mesure du 20/12/2026).
 *
 * Le plan pur vit dans `src/lib/rush-added-quests-fix.ts` (testé dans
 * `tests/unit/rush-added-quests-fix.test.ts`) : il ajoute `625 Là-haut sur la montagne`,
 * déplace `626 Le pic qui glace` dans Frigost après 624/625, répare les positions,
 * succès, liens DofusNoobs, conseils, l'alignement de 710/711 et le prérequis
 * « au choix » de 1317 (la base exigeait La destinée ET La fatalité).
 *
 * **Dry-run par défaut** : aucune écriture sans `--apply`. Idempotent : un second
 * passage ne trouve plus aucune correction.
 *
 * Usage (local) :
 *   npx -y tsx scripts/fix-rush-added-quests.ts
 *   npx -y tsx scripts/fix-rush-added-quests.ts --apply
 *
 * Sur le VPS (bêta), lancer dans le conteneur **ops** (dépendances complètes) :
 *   docker compose ... run --rm -T ops-beta npx -y tsx scripts/fix-rush-added-quests.ts
 */
import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  planRushAddedQuestsFix,
  resolvePendingSequenceIds,
  type RushFixBlock,
  type RushFixUpdateData,
} from "../src/lib/rush-added-quests-fix";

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

    const blocks: RushFixBlock[] = guide.milestones.map((milestone) => ({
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
        mapPositions: sequence.mapPositions,
        activityTags: sequence.activityTags,
        tips: sequence.tips,
        dofusdbUrl: sequence.dofusdbUrl,
        dofuspourlesnoobsUrl: sequence.dofuspourlesnoobsUrl,
        dungeonId: sequence.dungeonId,
        dungeonIds: sequence.dungeonIds ?? [],
      })),
    }));
    const dungeons = await db.dungeon.findMany({ select: { id: true, name: true } });

    const plan = planRushAddedQuestsFix({ blocks, dungeons });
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
      `\n${plan.creates.length} création(s), ${plan.updates.length} mise(s) à jour :`
    );
    for (const create of plan.creates) {
      console.log(
        `  ${APPLY ? "+" : "[DRY]"} créer « ${create.name} » (${create.questDbId}) — bloc « ${create.blockTitle} » — ordre ${create.order}`
      );
    }
    for (const update of plan.updates) {
      const icon = update.data.milestoneId ? "→" : "~";
      console.log(
        `  ${APPLY ? "+" : "[DRY]"} ${icon} « ${update.name} » (${update.questDbIds.join(",")}) — ${update.changes.join(" ; ")}`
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
      for (const update of plan.updates) {
        if (update.data.milestoneId) milestoneIds.add(update.data.milestoneId);
      }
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
            dofusdbUrl: create.data.dofusdbUrl,
            dofuspourlesnoobsUrl: create.data.dofuspourlesnoobsUrl,
            alignReq: create.data.alignReq,
            dungeonId: create.data.dungeonId,
            dungeonIds: create.data.dungeonIds,
            isPartial: create.data.isPartial,
            isPublished: create.data.isPublished,
          },
        });
        createdIds.set(create.questDbId, created.id);
      }

      for (const update of plan.updates) {
        const data = buildUpdateData(update.data, createdIds);
        await tx.guideSequence.update({ where: { id: update.id }, data });
      }
    });

    console.log(
      `\n✅ Appliqué : ${plan.creates.length} création(s), ${plan.updates.length} mise(s) à jour.`
    );
  } finally {
    await db.$disconnect();
    await pool.end();
  }
}

function buildUpdateData(
  input: RushFixUpdateData,
  createdIds: ReadonlyMap<number, string>
): Prisma.GuideSequenceUncheckedUpdateInput {
  const data: Prisma.GuideSequenceUncheckedUpdateInput = {};
  if (input.milestoneId !== undefined) data.milestoneId = input.milestoneId;
  if (input.order !== undefined) data.order = input.order;
  if (input.alignReq !== undefined) data.alignReq = input.alignReq;
  if (input.mapPositions !== undefined) {
    data.mapPositions = input.mapPositions as Prisma.InputJsonValue;
  }
  if (input.activityTags !== undefined) {
    const resolved = resolvePendingSequenceIds(input.activityTags, createdIds);
    data.activityTags = resolved as Prisma.InputJsonValue;
  }
  if (input.tips !== undefined) data.tips = input.tips;
  if (input.dofusdbUrl !== undefined) data.dofusdbUrl = input.dofusdbUrl;
  if (input.dofuspourlesnoobsUrl !== undefined) {
    data.dofuspourlesnoobsUrl = input.dofuspourlesnoobsUrl;
  }
  if (input.dungeonId !== undefined) data.dungeonId = input.dungeonId;
  if (input.dungeonIds !== undefined) data.dungeonIds = input.dungeonIds;
  return data;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
