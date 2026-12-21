"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import {
  buildRushMultiDeclared,
  normalizeRushMulti,
  pruneRushMulti,
  sanitizeRushMultiSlots,
  switchRushMultiActive,
  RUSH_MULTI_MAX,
  RUSH_MULTI_MIN,
  RUSH_MULTI_SLOT_MAX,
  type RushMultiState,
} from "@/lib/rush-multi";
import { getUserContext } from "./user-actions";

const RATE_LIMITED =
  "Trop de modifications du rush multi d'affilée. Réessaie dans un instant.";

const guildIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9_-]+$/, "Identifiant de guilde invalide");
const slotSchema = z.string().trim().min(1).max(RUSH_MULTI_SLOT_MAX);

const saveSchema = z.object({
  guildId: guildIdSchema,
  characterSlots: z.array(slotSchema).max(RUSH_MULTI_MAX),
  activeSlot: slotSchema.optional(),
});

const switchSchema = z.object({
  guildId: guildIdSchema,
  slot: slotSchema,
});

const clearSchema = z.object({ guildId: guildIdSchema });

type RushMultiActionResult =
  | { success: true; rushMulti: RushMultiState | null }
  | { success: false; error: string };

async function loadDeclaredForProfile(profileId: string) {
  const profile = await db.userProfile.findUnique({
    where: { id: profileId },
    select: { pseudoDofus: true, classe: true, altPseudos: true },
  });
  if (!profile) return null;
  const mules = Array.isArray(profile.altPseudos)
    ? (profile.altPseudos as Array<{ pseudo?: string | null; classe?: string | null }>)
    : [];
  return buildRushMultiDeclared({
    main: { pseudo: profile.pseudoDofus, classe: profile.classe },
    mules,
  });
}

function revalidateRush(guildId: string) {
  try {
    revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/rush-sylvestre`);
  } catch {
    /* best-effort */
  }
}

/** Lance ou remplace la sélection du rush multi du membre (2 à 8 personnages déclarés avec classe). */
export async function saveMyRushMulti(raw: unknown): Promise<RushMultiActionResult> {
  const parsed = saveSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: "Paramètres invalides" };

  const ctx = await getUserContext(parsed.data.guildId);
  if (!ctx.isAuthenticated || !ctx.isMember || !ctx.profileId) {
    return { success: false, error: "Non autorisé" };
  }
  const limited = await rateLimit(`rush-multi:${ctx.profileId}`, 30, 60_000);
  if (!limited.success) return { success: false, error: RATE_LIMITED };

  const declared = await loadDeclaredForProfile(ctx.profileId);
  if (!declared) return { success: false, error: "Profil introuvable" };

  const slots = sanitizeRushMultiSlots(declared, parsed.data.characterSlots);
  if (slots.length < RUSH_MULTI_MIN || slots.length > RUSH_MULTI_MAX) {
    return {
      success: false,
      error: `Choisis entre ${RUSH_MULTI_MIN} et ${RUSH_MULTI_MAX} personnages déclarés avec une classe.`,
    };
  }
  const activeSlot =
    parsed.data.activeSlot && slots.includes(parsed.data.activeSlot)
      ? parsed.data.activeSlot
      : slots[0];
  const state = normalizeRushMulti({
    guideSlug: "rush-sylvestre",
    characterSlots: slots,
    activeSlot,
  });
  if (!state) return { success: false, error: "Sélection invalide" };

  try {
    await db.userProfile.update({
      where: { id: ctx.profileId },
      data: { rushMulti: state as never, userUpdatedAt: new Date() },
    });
  } catch (error) {
    logger.error("[RushMulti] Enregistrement impossible", { error });
    return { success: false, error: "Impossible d'enregistrer le rush multi." };
  }

  revalidateRush(parsed.data.guildId);
  return { success: true, rushMulti: state };
}

/** Change le personnage actif (doit appartenir à la sélection persistée). */
export async function switchMyRushMultiActive(raw: unknown): Promise<RushMultiActionResult> {
  const parsed = switchSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: "Paramètres invalides" };

  const ctx = await getUserContext(parsed.data.guildId);
  if (!ctx.isAuthenticated || !ctx.isMember || !ctx.profileId) {
    return { success: false, error: "Non autorisé" };
  }
  const limited = await rateLimit(`rush-multi:${ctx.profileId}`, 120, 60_000);
  if (!limited.success) return { success: false, error: RATE_LIMITED };

  const [profile, declared] = await Promise.all([
    db.userProfile.findUnique({
      where: { id: ctx.profileId },
      select: { rushMulti: true },
    }),
    loadDeclaredForProfile(ctx.profileId),
  ]);
  if (!profile || !declared) return { success: false, error: "Profil introuvable" };

  const current = pruneRushMulti(profile.rushMulti, declared);
  if (!current) return { success: false, error: "Aucun rush multi actif" };
  const next = switchRushMultiActive(current, parsed.data.slot);
  if (!next) return { success: false, error: "Personnage hors du rush multi" };

  try {
    await db.userProfile.update({
      where: { id: ctx.profileId },
      data: { rushMulti: next as never, userUpdatedAt: new Date() },
    });
  } catch (error) {
    logger.error("[RushMulti] Bascule active impossible", { error });
    return { success: false, error: "Impossible de changer de personnage." };
  }
  return { success: true, rushMulti: next };
}

/** Désactive le rush multi (les progressions des personnages restent intactes). */
export async function clearMyRushMulti(raw: unknown): Promise<RushMultiActionResult> {
  const parsed = clearSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: "Paramètres invalides" };
  const ctx = await getUserContext(parsed.data.guildId);
  if (!ctx.isAuthenticated || !ctx.isMember || !ctx.profileId) {
    return { success: false, error: "Non autorisé" };
  }
  const limited = await rateLimit(`rush-multi:${ctx.profileId}`, 30, 60_000);
  if (!limited.success) return { success: false, error: RATE_LIMITED };
  try {
    await db.userProfile.update({
      where: { id: ctx.profileId },
      data: { rushMulti: null as never, userUpdatedAt: new Date() },
    });
  } catch (error) {
    logger.error("[RushMulti] Désactivation impossible", { error });
    return { success: false, error: "Impossible de désactiver le rush multi." };
  }
  revalidateRush(parsed.data.guildId);
  return { success: true, rushMulti: null };
}
