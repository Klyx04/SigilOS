"use server";

/**
 * Succès déjà validés sur un post Donjons & Quêtes (lecture seule).
 *
 * Sert la modale de détail (pastilles par participant + alerte de candidature)
 * et les embeds Discord. Aucune migration : lit `UserDungeonProgress`.
 */

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import {
  extractDjPostAchievementTargets,
  targetAchievementIds,
  type DjPostAchievementTarget,
} from "@/lib/dj-post-achievement-fit";
import { getUserContext, type ActionResponse } from "./user-actions";

export type DjPostAchievementFitPayload = {
  targets: DjPostAchievementTarget[];
  /** profileId → identifiants de succès visés déjà validés (tous personnages confondus). */
  completedByProfile: Record<string, string[]>;
  profileIds: string[];
};

const Schema = z.object({
  guildId: z.string().min(1).max(32),
  postId: z.string().min(1).max(64),
});

export async function getDjPostAchievementFit(
  rawGuildId: string,
  rawPostId: string
): Promise<ActionResponse<DjPostAchievementFitPayload>> {
  const parsed = Schema.safeParse({ guildId: rawGuildId, postId: rawPostId });
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const { guildId, postId } = parsed.data;

  const user = await getUserContext(guildId);
  if (!user.canViewFinder) return { success: false, error: "Accès refusé" };

  const limited = await rateLimit(
    `dj-ach-fit:${user.profileId ?? user.id ?? "anon"}`,
    60,
    60_000
  );
  if (!limited.success) return { success: false, error: "Trop de requêtes — réessaie dans une minute." };

  try {
    const guildConfig = await db.guildConfig.findUnique({
      where: { discordGuildId: guildId },
      select: { id: true },
    });
    if (!guildConfig) return { success: false, error: "Guilde introuvable" };

    const post = await db.djSearchPost.findFirst({
      where: { id: postId, guildId: guildConfig.id },
      select: {
        id: true,
        profileId: true,
        wantedAchievementIds: true,
        dungeonsJson: true,
        dungeon: {
          select: {
            name: true,
            achievements: {
              select: {
                id: true,
                challenge: { select: { name: true, iconUrl: true, slug: true } },
              },
            },
          },
        },
        participants: {
          where: { status: { in: ["ACCEPTED", "PENDING"] } },
          select: { profileId: true },
        },
      },
    });
    if (!post) return { success: false, error: "Post introuvable" };

    const targets = extractDjPostAchievementTargets(post);
    if (targets.length === 0) {
      return {
        success: true,
        data: { targets: [], completedByProfile: {}, profileIds: [] },
      };
    }

    const achievementIds = targetAchievementIds(targets);
    const profileIds = [
      ...new Set([post.profileId, ...post.participants.map((participant) => participant.profileId)]),
    ].slice(0, 64);

    const rows = await db.userDungeonProgress.findMany({
      where: {
        profileId: { in: profileIds },
        achievementId: { in: achievementIds },
        profile: { guildId: guildConfig.id, status: "ACTIVE" },
      },
      select: { profileId: true, achievementId: true },
      take: 10_000,
    });

    const completedByProfile: Record<string, string[]> = {};
    for (const profileId of profileIds) completedByProfile[profileId] = [];
    for (const row of rows) {
      const list = completedByProfile[row.profileId];
      if (list && !list.includes(row.achievementId)) list.push(row.achievementId);
    }

    return { success: true, data: { targets, completedByProfile, profileIds } };
  } catch (error) {
    logger.error("[getDjPostAchievementFit] Erreur", { error });
    return { success: false, error: "Impossible de charger les succès des participants." };
  }
}
