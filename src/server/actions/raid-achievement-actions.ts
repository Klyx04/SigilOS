"use server";

import { z } from "zod";
import { successIconUrl } from "@/lib/achievement-icon";
import {
  RAID_CATALOG,
  listRaidObjectives,
  type RaidTabEntry,
} from "@/lib/raid-achievements";
import { logger } from "@/lib/logger";
import { getUserContext } from "@/server/actions/user-actions";
import { ensureRaidCatalogRows } from "@/server/raid-achievements";

const GuildSchema = z.object({ guildId: z.string().min(1).max(64) });

/**
 * Catalogue de l'onglet **Raids** : 2 raids, **22 objectifs granulaires** (19 monstres + 3
 * objectifs sans monstre) cochables individuellement. Gardé par l'auth + `canViewSucces` ;
 * matérialise les lignes de jeu déterministes au premier appel (idempotent, zéro migration).
 */
export async function getRaidAchievements(
  rawGuildId: string
): Promise<{ success: boolean; error?: string; data?: RaidTabEntry[] }> {
  const parsed = GuildSchema.safeParse({ guildId: rawGuildId });
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const user = await getUserContext(parsed.data.guildId);
  if (!user.canViewSucces) return { success: false, error: "Accès refusé" };

  try {
    await ensureRaidCatalogRows();
    const objectives = listRaidObjectives();

    const data: RaidTabEntry[] = RAID_CATALOG.map((raid) => {
      const raidObjectives = objectives.filter((objective) =>
        raid.achievements.some((achievement) => achievement.key === objective.groupKey)
      );
      let previousGroup = "";
      let groupIndex = -1;
      let groupTotal = 0;
      const achievements = raidObjectives.map((objective) => {
        if (objective.groupKey !== previousGroup) {
          previousGroup = objective.groupKey;
          groupIndex = 0;
          groupTotal = raidObjectives.filter(
            (item) => item.groupKey === objective.groupKey
          ).length;
        } else {
          groupIndex += 1;
        }
        const iconUrl = successIconUrl(objective.iconId);
        const groupIconUrl = successIconUrl(objective.groupIconId);
        const mobImageUrl = objective.mob
          ? `/api/assets-dofus/monsters/${objective.mob.id}`
          : null;
        return {
          id: objective.achievementId,
          points: objective.points,
          description: objective.description,
          imageUrl: iconUrl,
          challenge: {
            id: objective.challengeId,
            name: objective.name,
            iconUrl,
          },
          mobImageUrl,
          raidGroup: {
            key: objective.groupKey,
            name: objective.groupName,
            iconUrl: groupIconUrl,
            hasMobs: objective.groupHasMobs,
            index: groupIndex,
            total: groupTotal,
          },
        };
      });
      return {
        id: raid.dungeonId,
        name: raid.name,
        bossName: raid.bossName,
        slug: raid.slug,
        level: raid.level,
        imageUrl: raid.imageUrl,
        isRaidBoss: true,
        raidId: raid.raidId,
        achievements,
      };
    });

    return { success: true, data };
  } catch (error) {
    logger.error("[getRaidAchievements] Erreur", { error });
    return { success: false, error: "Impossible de charger les raids." };
  }
}
