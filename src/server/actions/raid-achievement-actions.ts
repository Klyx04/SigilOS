"use server";

import { z } from "zod";
import { db } from "@/lib/prisma";
import { successIconUrl } from "@/lib/achievement-icon";
import { RAID_CATALOG, type RaidTabEntry } from "@/lib/raid-achievements";
import { visibleDungeonAchievements } from "@/lib/dungeon-no-achievement";
import { logger } from "@/lib/logger";
import { getUserContext } from "@/server/actions/user-actions";
import { ensureRaidCatalogRows } from "@/server/raid-achievements";

const GuildSchema = z.object({ guildId: z.string().min(1).max(64) });

/**
 * Catalogue de l'onglet **Raids** (2 raids, 8 succès, 19 monstres objectifs).
 * Gardé par l'auth + `canViewSucces` ; matérialise les lignes de jeu déterministes au premier
 * appel (idempotent, zéro migration) puis lit l'état en base.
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
    const rows = await db.dungeon.findMany({
      where: { id: { in: RAID_CATALOG.map((raid) => raid.dungeonId) } },
      include: {
        achievements: {
          include: {
            challenge: { select: { id: true, name: true, iconUrl: true, slug: true } },
          },
        },
      },
    });

    const data: RaidTabEntry[] = RAID_CATALOG.map((raid) => {
      const row = rows.find((item) => item.id === raid.dungeonId);
      const visible = visibleDungeonAchievements(row?.achievements ?? []);
      const achievements = raid.achievements.map((definition) => {
        const found: any = visible.find(
          (item: any) =>
            item.id === definition.achievementId || item.challengeId === definition.challengeId
        );
        const iconUrl =
          found?.imageUrl ?? found?.challenge?.iconUrl ?? successIconUrl(definition.iconId);
        return {
          id: (found?.id as string | undefined) ?? definition.achievementId,
          points: typeof found?.points === "number" ? found.points : definition.points,
          description:
            (found?.description as string | null | undefined) ?? definition.description,
          imageUrl: iconUrl ?? null,
          challenge: {
            id: (found?.challenge?.id as string | undefined) ?? definition.challengeId,
            name: (found?.challenge?.name as string | undefined) ?? definition.name,
            iconUrl: iconUrl ?? null,
          },
          mobs: definition.mobs,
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
