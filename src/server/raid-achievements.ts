/**
 * Lignes de jeu **Raids** (Succès) — ensure idempotent sans migration.
 *
 * Les succès de raid viennent du client (catégorie Raid 208). Chaque **objectif granulaire**
 * (un monstre = une coche simple ; Exploration / Sel = le succès lui-même) est matérialisé en
 * `Challenge` + `DungeonAchievement` à ids **déterministes** sous 2 lignes `Dungeon`
 * (`isRaidBoss = true`), pour que `UserDungeonProgress` (FK) et les annuaires de guilde
 * fonctionnent comme pour n'importe quel donjon.
 *
 * Module serveur **sans `"use server"`** (non exposé au client). Appelé à l'ouverture de
 * l'onglet Raids et avant tout toggle/coche ; une fois les lignes présentes, la lecture est
 * purement read-only.
 */
import { db } from "@/lib/prisma";
import { successIconUrl } from "@/lib/achievement-icon";
import {
  RAID_CATALOG,
  RAID_DUNGEON_IDS,
  listRaidObjectives,
} from "@/lib/raid-achievements";

const EXPECTED_OBJECTIVES = listRaidObjectives().length;

export async function ensureRaidCatalogRows(): Promise<void> {
  const [dungeons, objectiveCount] = await Promise.all([
    db.dungeon.findMany({
      where: { id: { in: [...RAID_DUNGEON_IDS] } },
      select: { id: true },
    }),
    db.dungeonAchievement.count({
      where: { dungeonId: { in: [...RAID_DUNGEON_IDS] } },
    }),
  ]);
  if (dungeons.length === RAID_DUNGEON_IDS.length && objectiveCount >= EXPECTED_OBJECTIVES) {
    return;
  }

  for (const raid of RAID_CATALOG) {
    await db.dungeon.upsert({
      where: { id: raid.dungeonId },
      update: {
        name: raid.name,
        bossName: raid.bossName,
        slug: raid.slug,
        level: raid.level,
        imageUrl: raid.imageUrl,
        isRaidBoss: true,
        raidId: raid.raidId,
      },
      create: {
        id: raid.dungeonId,
        name: raid.name,
        bossName: raid.bossName,
        slug: raid.slug,
        level: raid.level,
        imageUrl: raid.imageUrl,
        isRaidBoss: true,
        raidId: raid.raidId,
      },
    });
    for (const achievement of raid.achievements) {
      const objectives = listRaidObjectives().filter(
        (objective) => objective.groupKey === achievement.key
      );
      for (const objective of objectives) {
        const iconUrl = successIconUrl(objective.iconId);
        await db.challenge.upsert({
          where: { id: objective.challengeId },
          update: {
            name: objective.dbName,
            slug: objective.slug,
            description: objective.description,
            iconUrl,
          },
          create: {
            id: objective.challengeId,
            name: objective.dbName,
            slug: objective.slug,
            description: objective.description,
            iconUrl,
          },
        });
        await db.dungeonAchievement.upsert({
          where: {
            dungeonId_challengeId: {
              dungeonId: raid.dungeonId,
              challengeId: objective.challengeId,
            },
          },
          update: {
            points: objective.points,
            description: objective.description,
            imageUrl: iconUrl,
          },
          create: {
            id: objective.achievementId,
            dungeonId: raid.dungeonId,
            challengeId: objective.challengeId,
            points: objective.points,
            description: objective.description,
            imageUrl: iconUrl,
          },
        });
      }
    }
  }
}
