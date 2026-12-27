"use server";

/**
 * Succès & Avis — « Je cherche » (TTL 30 j), résumés compacts de guilde,
 * tiroir des membres à la demande et comparaison d'un groupe (2–4 membres).
 *
 * Toutes les actions sont gardées : auth + permission (`canEditOwnSucces` /
 * `canViewGuildSucces`), isolation `guildId` résolue côté serveur, Zod borné,
 * rate-limit Redis, cibles vérifiées avant écriture.
 */

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { visibleDungeonAchievements } from "@/lib/dungeon-no-achievement";
import {
  computeCommonMissingAchievements,
  computeSeekExpiry,
  filterAchievementMembers,
  filterMembersByClass,
  type SuccesSeekFilter,
} from "@/lib/succes-social";
import {
  readSuccesCharacters,
  resolveSuccesCharacterSlotOrNull,
  SUCCES_SLOT_MAX,
} from "@/lib/succes-characters";
import { getUserContext, type ActionResponse } from "./user-actions";

export type SuccesMember = {
  id: string;
  name: string;
  imageUrl: string | null;
  classe: string | null;
};

export type AchievementGuildSummary = {
  achievementId: string;
  completedCount: number;
  missingCount: number;
  activeSeekerCount: number;
  activeSeekers: SuccesMember[];
};

export type DungeonGuildSummary = {
  totalMembers: number;
  achievements: AchievementGuildSummary[];
  /** Identifiants des succès pour lesquels MOI je suis en recherche active. */
  mySeekingIds: string[];
};

export type SuccesMemberPage = {
  members: SuccesMember[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
};

export type CompareGroupResult = {
  profiles: SuccesMember[];
  total: number;
  groups: {
    dungeonId: string;
    dungeonName: string;
    bossName: string | null;
    level: number | null;
    slug: string | null;
    imageUrl: string | null;
    achievements: {
      achievementId: string;
      name: string;
      description: string | null;
      points: number;
      iconUrl: string | null;
      /** Membres sélectionnés qui n'ont pas encore validé ce succès. */
      missingMembers: { id: string; name: string; classe: string | null }[];
    }[];
  }[];
};

const GuildIdSchema = z.string().min(1).max(32);
const TargetSchema = z.object({
  guildId: GuildIdSchema,
  dungeonId: z.string().min(1).max(64),
  achievementId: z.string().min(1).max(64),
  characterSlot: z.string().max(SUCCES_SLOT_MAX).optional(),
});
const BountyTargetSchema = z.object({
  guildId: GuildIdSchema,
  bountyId: z.string().min(1).max(64),
  characterSlot: z.string().max(SUCCES_SLOT_MAX).optional(),
});
const MembersSchema = z.object({
  guildId: GuildIdSchema,
  dungeonId: z.string().min(1).max(64),
  achievementId: z.string().min(1).max(64),
  filter: z.enum(["seeking", "missing", "completed"]).default("seeking"),
  query: z.string().max(60).optional(),
  classe: z.string().max(40).optional(),
  page: z.number().int().min(1).max(1000).optional(),
});
const BountyMembersSchema = z.object({
  guildId: GuildIdSchema,
  bountyId: z.string().min(1).max(64),
  filter: z.enum(["seeking", "missing", "completed"]).default("seeking"),
  query: z.string().max(60).optional(),
  classe: z.string().max(40).optional(),
  page: z.number().int().min(1).max(1000).optional(),
});
const CompareSchema = z.object({
  guildId: GuildIdSchema,
  profileIds: z.array(z.string().min(1).max(64)).min(2).max(4),
});

const MEMBER_PAGE_SIZE = 24;

async function resolveInternalGuildId(guildId: string): Promise<string | null> {
  const guild = await db.guildConfig.findUnique({
    where: { discordGuildId: guildId },
    select: { id: true },
  });
  return guild?.id ?? null;
}

function displayName(profile: {
  pseudoDofus?: string | null;
  discordNickname?: string | null;
}): string {
  return profile.pseudoDofus || profile.discordNickname || "Inconnu";
}

/** Slot de personnage validé contre les personnages déclarés du profil (fail-closed). */
async function resolveProfileCharacterSlot(
  profileId: string,
  raw: string | undefined
): Promise<string | null> {
  const profile = await db.userProfile.findUnique({
    where: { id: profileId },
    select: { pseudoDofus: true, classe: true, altPseudos: true },
  });
  return resolveSuccesCharacterSlotOrNull(raw, readSuccesCharacters(profile ?? {}));
}

async function loadActiveMembers(internalGuildId: string): Promise<SuccesMember[]> {
  const members = await db.userProfile.findMany({
    where: { guildId: internalGuildId, status: "ACTIVE" },
    select: {
      id: true,
      pseudoDofus: true,
      discordNickname: true,
      classe: true,
      user: { select: { image: true } },
    },
    orderBy: [{ pseudoDofus: "asc" }],
    take: 1000,
  });
  return members
    .map((member) => ({
      id: member.id,
      name: displayName(member),
      imageUrl: member.user?.image ?? null,
      classe: member.classe ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
}

function normalizeQuery(query?: string): string {
  return (query ?? "").trim().toLowerCase();
}

/** Rate-limit des lectures lourdes (résumés, tiroirs, liste des membres). */
async function allowRead(
  prefix: string,
  user: { profileId?: string | null; id?: string | null },
  max: number
): Promise<boolean> {
  const limited = await rateLimit(`${prefix}:${user.profileId ?? user.id ?? "anon"}`, max, 60_000);
  return limited.success;
}

function paginate(members: SuccesMember[], page?: number): SuccesMemberPage {
  const total = members.length;
  const pageCount = Math.max(1, Math.ceil(total / MEMBER_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page ?? 1), pageCount);
  const start = (safePage - 1) * MEMBER_PAGE_SIZE;
  return {
    members: members.slice(start, start + MEMBER_PAGE_SIZE),
    total,
    page: safePage,
    pageCount,
    pageSize: MEMBER_PAGE_SIZE,
  };
}

// ---------------------------------------------------------------------------
// « Je cherche » — succès de donjon (donjons, raids, boss d'anomalie)
// ---------------------------------------------------------------------------

export async function toggleAchievementSeek(
  rawGuildId: string,
  rawDungeonId: string,
  rawAchievementId: string,
  rawCharacterSlot?: string
): Promise<ActionResponse<{ seeking: boolean; expiresAt: string | null }>> {
  const parsed = TargetSchema.safeParse({
    guildId: rawGuildId,
    dungeonId: rawDungeonId,
    achievementId: rawAchievementId,
    characterSlot: rawCharacterSlot,
  });
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const { guildId, dungeonId, achievementId } = parsed.data;

  const user = await getUserContext(guildId);
  if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non autorisé" };
  if (!user.canEditOwnSucces) return { success: false, error: "Accès refusé" };

  const limited = await rateLimit(`succes-seek:${user.profileId}`, 60, 60_000);
  if (!limited.success) return { success: false, error: "Trop d'actions — réessaie dans une minute." };

  try {
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    const profile = await db.userProfile.findFirst({
      where: { id: user.profileId, guildId: internalGuildId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!profile) return { success: false, error: "Profil introuvable" };

    const characterSlot = await resolveProfileCharacterSlot(user.profileId, parsed.data.characterSlot);
    if (!characterSlot) return { success: false, error: "Personnage inconnu." };

    // La cible doit appartenir au donjon demandé (jamais un id fourni tel quel).
    const achievement = await db.dungeonAchievement.findFirst({
      where: { id: achievementId, dungeonId },
      select: { id: true },
    });
    if (!achievement) return { success: false, error: "Succès introuvable pour ce donjon" };

    // La validation est par personnage : un succès validé sur une mule ne
    // bloque plus « Je cherche » sur le personnage sélectionné.
    const done = await db.userDungeonProgress.findFirst({
      where: { profileId: user.profileId, achievementId: achievement.id, characterSlot },
      select: { id: true },
    });
    if (done) {
      // Un succès validé n'est jamais « recherché » : on nettoie une éventuelle ligne.
      await db.dungeonAchievementSeek.deleteMany({
        where: { profileId: user.profileId, dungeonAchievementId: achievement.id },
      });
      return { success: false, error: "Succès déjà validé." };
    }

    const existing = await db.dungeonAchievementSeek.findUnique({
      where: {
        profileId_dungeonAchievementId: {
          profileId: user.profileId,
          dungeonAchievementId: achievement.id,
        },
      },
      select: { id: true },
    });

    if (existing) {
      await db.dungeonAchievementSeek.deleteMany({ where: { id: existing.id } });
      revalidatePath(`/dashboard/${guildId}/succes`);
      return { success: true, data: { seeking: false, expiresAt: null } };
    }

    const expiresAt = computeSeekExpiry();
    await db.dungeonAchievementSeek.upsert({
      where: {
        profileId_dungeonAchievementId: {
          profileId: user.profileId,
          dungeonAchievementId: achievement.id,
        },
      },
      create: {
        profileId: user.profileId,
        dungeonAchievementId: achievement.id,
        expiresAt,
      },
      update: { expiresAt },
    });
    revalidatePath(`/dashboard/${guildId}/succes`);
    return { success: true, data: { seeking: true, expiresAt: expiresAt.toISOString() } };
  } catch (error) {
    logger.error("[toggleAchievementSeek] Erreur", { error });
    return { success: false, error: "Impossible d'enregistrer la recherche." };
  }
}

// ---------------------------------------------------------------------------
// « Je cherche » — avis de recherche
// ---------------------------------------------------------------------------

export async function toggleBountySeek(
  rawGuildId: string,
  rawBountyId: string,
  rawCharacterSlot?: string
): Promise<ActionResponse<{ seeking: boolean; expiresAt: string | null }>> {
  const parsed = BountyTargetSchema.safeParse({
    guildId: rawGuildId,
    bountyId: rawBountyId,
    characterSlot: rawCharacterSlot,
  });
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const { guildId, bountyId } = parsed.data;

  const user = await getUserContext(guildId);
  if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non autorisé" };
  if (!user.canEditOwnSucces) return { success: false, error: "Accès refusé" };

  const limited = await rateLimit(`bounty-seek:${user.profileId}`, 60, 60_000);
  if (!limited.success) return { success: false, error: "Trop d'actions — réessaie dans une minute." };

  try {
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    const profile = await db.userProfile.findFirst({
      where: { id: user.profileId, guildId: internalGuildId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!profile) return { success: false, error: "Profil introuvable" };

    const characterSlot = await resolveProfileCharacterSlot(user.profileId, parsed.data.characterSlot);
    if (!characterSlot) return { success: false, error: "Personnage inconnu." };

    const bounty = await db.bounty.findFirst({
      where: { id: bountyId, isBountyMonster: true },
      select: { id: true },
    });
    if (!bounty) return { success: false, error: "Cet avis de recherche n'existe pas." };

    const done = await db.userBountyCompletion.findFirst({
      where: { userId: user.profileId, bountyId: bounty.id, characterSlot },
      select: { id: true },
    });
    if (done) {
      await db.bountySeek.deleteMany({
        where: { profileId: user.profileId, bountyId: bounty.id },
      });
      return { success: false, error: "Avis déjà validé." };
    }

    const existing = await db.bountySeek.findUnique({
      where: {
        profileId_bountyId: { profileId: user.profileId, bountyId: bounty.id },
      },
      select: { id: true },
    });
    if (existing) {
      await db.bountySeek.deleteMany({ where: { id: existing.id } });
      revalidatePath(`/dashboard/${guildId}/succes`);
      return { success: true, data: { seeking: false, expiresAt: null } };
    }

    const expiresAt = computeSeekExpiry();
    await db.bountySeek.upsert({
      where: {
        profileId_bountyId: { profileId: user.profileId, bountyId: bounty.id },
      },
      create: { profileId: user.profileId, bountyId: bounty.id, expiresAt },
      update: { expiresAt },
    });
    revalidatePath(`/dashboard/${guildId}/succes`);
    return { success: true, data: { seeking: true, expiresAt: expiresAt.toISOString() } };
  } catch (error) {
    logger.error("[toggleBountySeek] Erreur", { error });
    return { success: false, error: "Impossible d'enregistrer la recherche." };
  }
}

// ---------------------------------------------------------------------------
// Résumés compacts + tiroir des membres (jamais la liste complète d'office)
// ---------------------------------------------------------------------------

export async function getDungeonGuildSummary(
  rawGuildId: string,
  rawDungeonId: string
): Promise<ActionResponse<DungeonGuildSummary>> {
  const parsed = z
    .object({ guildId: GuildIdSchema, dungeonId: z.string().min(1).max(64) })
    .safeParse({ guildId: rawGuildId, dungeonId: rawDungeonId });
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const { guildId, dungeonId } = parsed.data;

  const user = await getUserContext(guildId);
  if (!user.canViewGuildSucces) return { success: false, error: "Accès refusé" };
  if (!(await allowRead("succes-dungeon-summary", user, 180))) {
    return { success: false, error: "Trop de requêtes — réessaie dans une minute." };
  }

  try {
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    const [achievementsRaw, members] = await Promise.all([
      db.dungeonAchievement.findMany({
        where: { dungeonId },
        include: {
          challenge: { select: { name: true, iconUrl: true, slug: true, description: true } },
        },
      }),
      loadActiveMembers(internalGuildId),
    ]);
    const achievements = visibleDungeonAchievements(achievementsRaw);
    const achievementIds = achievements.map((a) => a.id);
    if (achievementIds.length === 0) {
      return {
        success: true,
        data: { totalMembers: members.length, achievements: [], mySeekingIds: [] },
      };
    }

    const [progress, seeks] = await Promise.all([
      db.userDungeonProgress.findMany({
        where: {
          achievementId: { in: achievementIds },
          profile: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { achievementId: true, profileId: true },
        take: 20_000,
      }),
      db.dungeonAchievementSeek.findMany({
        where: {
          dungeonAchievementId: { in: achievementIds },
          profile: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { dungeonAchievementId: true, profileId: true },
        take: 20_000,
      }),
    ]);

    const mySeekingIds = seeks
      .filter((s) => s.profileId === user.profileId)
      .map((s) => s.dungeonAchievementId);
    const memberById = new Map(members.map((m) => [m.id, m]));
    const completedByAchievement = new Map<string, Set<string>>();
    for (const row of progress) {
      const set = completedByAchievement.get(row.achievementId) ?? new Set<string>();
      set.add(row.profileId);
      completedByAchievement.set(row.achievementId, set);
    }
    const seekersByAchievement = new Map<string, SuccesMember[]>();
    for (const row of seeks) {
      if (completedByAchievement.get(row.dungeonAchievementId)?.has(row.profileId)) continue;
      const member = memberById.get(row.profileId);
      if (!member) continue;
      const list = seekersByAchievement.get(row.dungeonAchievementId) ?? [];
      list.push(member);
      seekersByAchievement.set(row.dungeonAchievementId, list);
    }

    const data: AchievementGuildSummary[] = achievements.map((achievement) => {
      const done = completedByAchievement.get(achievement.id)?.size ?? 0;
      const seekers = (seekersByAchievement.get(achievement.id) ?? []).sort((a, b) =>
        a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
      );
      return {
        achievementId: achievement.id,
        completedCount: done,
        missingCount: Math.max(0, members.length - done),
        activeSeekerCount: seekers.length,
        activeSeekers: seekers.slice(0, 12),
      };
    });

    return {
      success: true,
      data: { totalMembers: members.length, achievements: data, mySeekingIds },
    };
  } catch (error) {
    logger.error("[getDungeonGuildSummary] Erreur", { error });
    return { success: false, error: "Impossible de charger le résumé de guilde." };
  }
}

export async function getAchievementMembers(
  raw: unknown
): Promise<ActionResponse<SuccesMemberPage>> {
  const parsed = MembersSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const { guildId, dungeonId, achievementId, filter, query, classe, page } = parsed.data;

  const user = await getUserContext(guildId);
  if (!user.canViewGuildSucces) return { success: false, error: "Accès refusé" };
  if (!(await allowRead("succes-achievement-members", user, 120))) {
    return { success: false, error: "Trop de requêtes — réessaie dans une minute." };
  }

  try {
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    const achievement = await db.dungeonAchievement.findFirst({
      where: { id: achievementId, dungeonId },
      select: { id: true },
    });
    if (!achievement) return { success: false, error: "Succès introuvable pour ce donjon" };

    const [members, progress, seeks] = await Promise.all([
      loadActiveMembers(internalGuildId),
      db.userDungeonProgress.findMany({
        where: {
          achievementId: achievement.id,
          profile: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { profileId: true },
        distinct: ["profileId"],
        take: 1000,
      }),
      db.dungeonAchievementSeek.findMany({
        where: {
          dungeonAchievementId: achievement.id,
          profile: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { profileId: true },
        take: 1000,
      }),
    ]);

    const filtered = filterAchievementMembers(members, {
      filter: filter as SuccesSeekFilter,
      completedIds: new Set(progress.map((p) => p.profileId)),
      seekingIds: new Set(seeks.map((s) => s.profileId)),
    });
    const byClass = filterMembersByClass(filtered, classe);
    const term = normalizeQuery(query);
    const searched = term
      ? byClass.filter((member) => member.name.toLowerCase().includes(term))
      : byClass;
    return { success: true, data: paginate(searched, page) };
  } catch (error) {
    logger.error("[getAchievementMembers] Erreur", { error });
    return { success: false, error: "Impossible de charger les membres." };
  }
}

export async function getBountyGuildSummary(
  rawGuildId: string,
  rawBountyId: string
): Promise<
  ActionResponse<{
    totalMembers: number;
    completedCount: number;
    missingCount: number;
    activeSeekerCount: number;
    activeSeekers: SuccesMember[];
    mySeeking: boolean;
  }>
> {
  const parsed = BountyTargetSchema.safeParse({ guildId: rawGuildId, bountyId: rawBountyId });
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const { guildId, bountyId } = parsed.data;

  const user = await getUserContext(guildId);
  if (!user.canViewGuildSucces) return { success: false, error: "Accès refusé" };
  if (!(await allowRead("succes-bounty-summary", user, 180))) {
    return { success: false, error: "Trop de requêtes — réessaie dans une minute." };
  }

  try {
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    const [members, progress, seeks] = await Promise.all([
      loadActiveMembers(internalGuildId),
      db.userBountyCompletion.findMany({
        where: {
          bountyId,
          user: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { userId: true },
        distinct: ["userId"],
        take: 1000,
      }),
      db.bountySeek.findMany({
        where: {
          bountyId,
          profile: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { profileId: true },
        take: 1000,
      }),
    ]);

    const completedIds = new Set(progress.map((p) => p.userId));
    const memberById = new Map(members.map((m) => [m.id, m]));
    const seekers = seeks
      .filter((s) => !completedIds.has(s.profileId))
      .map((s) => memberById.get(s.profileId))
      .filter((m): m is SuccesMember => Boolean(m))
      .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));

    return {
      success: true,
      data: {
        totalMembers: members.length,
        completedCount: completedIds.size,
        missingCount: Math.max(0, members.length - completedIds.size),
        activeSeekerCount: seekers.length,
        activeSeekers: seekers.slice(0, 12),
        mySeeking: seeks.some((s) => s.profileId === user.profileId),
      },
    };
  } catch (error) {
    logger.error("[getBountyGuildSummary] Erreur", { error });
    return { success: false, error: "Impossible de charger le résumé de cet avis." };
  }
}

export async function getBountyMembers(
  raw: unknown
): Promise<ActionResponse<SuccesMemberPage>> {
  const parsed = BountyMembersSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: "Données invalides" };
  const { guildId, bountyId, filter, query, classe, page } = parsed.data;

  const user = await getUserContext(guildId);
  if (!user.canViewGuildSucces) return { success: false, error: "Accès refusé" };
  if (!(await allowRead("succes-bounty-members", user, 120))) {
    return { success: false, error: "Trop de requêtes — réessaie dans une minute." };
  }

  try {
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    const bounty = await db.bounty.findFirst({
      where: { id: bountyId, isBountyMonster: true },
      select: { id: true },
    });
    if (!bounty) return { success: false, error: "Avis introuvable" };

    const [members, progress, seeks] = await Promise.all([
      loadActiveMembers(internalGuildId),
      db.userBountyCompletion.findMany({
        where: {
          bountyId: bounty.id,
          user: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { userId: true },
        distinct: ["userId"],
        take: 1000,
      }),
      db.bountySeek.findMany({
        where: {
          bountyId: bounty.id,
          profile: { guildId: internalGuildId, status: "ACTIVE" },
        },
        select: { profileId: true },
        take: 1000,
      }),
    ]);

    const filtered = filterAchievementMembers(members, {
      filter: filter as SuccesSeekFilter,
      completedIds: new Set(progress.map((p) => p.userId)),
      seekingIds: new Set(seeks.map((s) => s.profileId)),
    });
    const byClass = filterMembersByClass(filtered, classe);
    const term = normalizeQuery(query);
    const searched = term
      ? byClass.filter((member) => member.name.toLowerCase().includes(term))
      : byClass;
    return { success: true, data: paginate(searched, page) };
  } catch (error) {
    logger.error("[getBountyMembers] Erreur", { error });
    return { success: false, error: "Impossible de charger les membres." };
  }
}

// ---------------------------------------------------------------------------
// Comparer un groupe (2–4 membres de la guilde)
// ---------------------------------------------------------------------------

export async function getSuccesGuildMembers(
  rawGuildId: string
): Promise<ActionResponse<{ members: SuccesMember[]; me: string | null }>> {
  const parsed = GuildIdSchema.safeParse(rawGuildId);
  if (!parsed.success) return { success: false, error: "Données invalides" };

  const user = await getUserContext(parsed.data);
  if (!user.canViewGuildSucces) return { success: false, error: "Accès refusé" };
  if (!(await allowRead("succes-members", user, 60))) {
    return { success: false, error: "Trop de requêtes — réessaie dans une minute." };
  }

  try {
    const internalGuildId = await resolveInternalGuildId(parsed.data);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };
    const members = await loadActiveMembers(internalGuildId);
    return { success: true, data: { members, me: user.profileId ?? null } };
  } catch (error) {
    logger.error("[getSuccesGuildMembers] Erreur", { error });
    return { success: false, error: "Impossible de charger les membres de la guilde." };
  }
}

export async function compareGuildMembersMissingAchievements(
  rawGuildId: string,
  rawProfileIds: string[]
): Promise<ActionResponse<CompareGroupResult>> {
  const parsed = CompareSchema.safeParse({ guildId: rawGuildId, profileIds: rawProfileIds });
  if (!parsed.success) {
    return { success: false, error: "Sélectionne 2 à 4 membres de la guilde." };
  }
  const { guildId } = parsed.data;
  const profileIds = [...new Set(parsed.data.profileIds)];
  if (profileIds.length < 2) {
    return { success: false, error: "Sélectionne au moins 2 membres différents." };
  }

  const user = await getUserContext(guildId);
  if (!user.canViewGuildSucces) return { success: false, error: "Accès refusé" };

  const limited = await rateLimit(
    `succes-compare:${user.profileId ?? user.id ?? "anon"}`,
    30,
    60_000
  );
  if (!limited.success) {
    return { success: false, error: "Trop de comparaisons — réessaie dans une minute." };
  }

  try {
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

    const profilesRaw = await db.userProfile.findMany({
      where: { id: { in: profileIds }, guildId: internalGuildId, status: "ACTIVE" },
      select: {
        id: true,
        pseudoDofus: true,
        discordNickname: true,
        classe: true,
        user: { select: { image: true } },
      },
    });
    if (profilesRaw.length !== profileIds.length) {
      return { success: false, error: "Un des membres sélectionnés n'appartient pas à la guilde." };
    }
    const profiles: SuccesMember[] = profilesRaw.map((p) => ({
      id: p.id,
      name: displayName(p),
      imageUrl: p.user?.image ?? null,
      classe: p.classe ?? null,
    }));

    const achievementsRaw = await db.dungeonAchievement.findMany({
      include: {
        challenge: { select: { name: true, iconUrl: true, slug: true, description: true } },
        dungeon: {
          select: { id: true, name: true, bossName: true, level: true, slug: true, imageUrl: true },
        },
      },
      take: 5000,
    });
    const achievements = visibleDungeonAchievements(achievementsRaw);
    const achievementIds = achievements.map((a) => a.id);

    const progress = achievementIds.length
      ? await db.userDungeonProgress.findMany({
          where: { profileId: { in: profileIds }, achievementId: { in: achievementIds } },
          select: { profileId: true, achievementId: true },
          take: 50_000,
        })
      : [];

    const completedByProfile: Record<string, Set<string>> = {};
    for (const id of profileIds) completedByProfile[id] = new Set();
    for (const row of progress) {
      completedByProfile[row.profileId]?.add(row.achievementId);
    }

    const commonMissing = computeCommonMissingAchievements(
      achievements,
      completedByProfile,
      profileIds
    );

    const groupsByDungeon = new Map<string, CompareGroupResult["groups"][number]>();
    for (const achievement of commonMissing) {
      const dungeon = achievement.dungeon;
      if (!dungeon) continue;
      let group = groupsByDungeon.get(dungeon.id);
      if (!group) {
        group = {
          dungeonId: dungeon.id,
          dungeonName: dungeon.name,
          bossName: dungeon.bossName ?? null,
          level: dungeon.level ?? null,
          slug: dungeon.slug ?? null,
          imageUrl: dungeon.imageUrl ?? null,
          achievements: [],
        };
        groupsByDungeon.set(dungeon.id, group);
      }
      group.achievements.push({
        achievementId: achievement.id,
        name: achievement.challenge.name,
        description: achievement.description ?? achievement.challenge.description ?? null,
        points: achievement.points,
        iconUrl: achievement.imageUrl ?? achievement.challenge.iconUrl ?? null,
        missingMembers: profiles
          .filter((profile) => !completedByProfile[profile.id]?.has(achievement.id))
          .map((profile) => ({ id: profile.id, name: profile.name, classe: profile.classe })),
      });
    }

    const groups = [...groupsByDungeon.values()].sort(
      (a, b) => (a.level ?? 0) - (b.level ?? 0) || a.dungeonName.localeCompare(b.dungeonName, "fr")
    );

    return {
      success: true,
      data: { profiles, total: commonMissing.length, groups },
    };
  } catch (error) {
    logger.error("[compareGuildMembersMissingAchievements] Erreur", { error });
    return { success: false, error: "Impossible de comparer ces membres." };
  }
}
