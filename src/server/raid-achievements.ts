/**
 * Lignes de jeu **Raids** (Succès) — ensure idempotent sans migration.
 *
 * Les 8 succès de raid viennent du client (catégorie Raid 208) et n'existent pas dans le seed
 * historique : on matérialise 2 lignes `Dungeon` (`isRaidBoss = true`), 8 `Challenge` et 8
 * `DungeonAchievement` à ids **déterministes** pour que `UserDungeonProgress` (FK) et les
 * annuaires de guilde fonctionnent comme pour n'importe quel donjon.
 *
 * Module serveur **sans `"use server"`** (non exposé au client). Appelé à l'ouverture de
 * l'onglet Raids et avant tout toggle/coche ; une fois les lignes présentes, la lecture est
 * purement read-only.
 */
import { db } from "@/lib/prisma";
import { successIconUrl } from "@/lib/achievement-icon";
import { RAID_CATALOG, RAID_DUNGEON_IDS } from "@/lib/raid-achievements";

const EXPECTED_ACHIEVEMENTS = RAID_CATALOG.reduce(
  (total, raid) => total + raid.achievements.length,
  0
);

export async function ensureRaidCatalogRows(): Promise<void> {
  const [dungeons, achievementCount] = await Promise.all([
    db.dungeon.findMany({
      where: { id: { in: [...RAID_DUNGEON_IDS] } },
      select: { id: true },
    }),
    db.dungeonAchievement.count({
      where: { dungeonId: { in: [...RAID_DUNGEON_IDS] } },
    }),
  ]);
  if (dungeons.length === RAID_DUNGEON_IDS.length && achievementCount >= EXPECTED_ACHIEVEMENTS) {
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
      const iconUrl = successIconUrl(achievement.iconId);
      await db.challenge.upsert({
        where: { id: achievement.challengeId },
        update: {
          name: achievement.name,
          slug: achievement.slug,
          description: achievement.description,
          iconUrl,
        },
        create: {
          id: achievement.challengeId,
          name: achievement.name,
          slug: achievement.slug,
          description: achievement.description,
          iconUrl,
        },
      });
      await db.dungeonAchievement.upsert({
        where: {
          dungeonId_challengeId: {
            dungeonId: raid.dungeonId,
            challengeId: achievement.challengeId,
          },
        },
        update: {
          points: achievement.points,
          description: achievement.description,
          imageUrl: iconUrl,
        },
        create: {
          id: achievement.achievementId,
          dungeonId: raid.dungeonId,
          challengeId: achievement.challengeId,
          points: achievement.points,
          description: achievement.description,
          imageUrl: iconUrl,
        },
      });
    }
  }
}
