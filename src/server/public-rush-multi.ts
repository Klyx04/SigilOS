/**
 * Guide public — **rush multi-compte du visiteur connecté** (2 à 8 personnages déclarés).
 *
 * Même règle que l'interne : uniquement les personnages du profil public courant, avec une
 * classe déclarée. `publicProfileId` vient de la session, jamais du client.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { getPublicAccount } from "@/server/public-account";
import {
  buildRushMultiDeclared,
  normalizeRushMulti,
  pruneRushMulti,
  sanitizeRushMultiSlots,
  switchRushMultiActive,
  readRushMulti,
  RUSH_MULTI_MAX,
  RUSH_MULTI_MIN,
  RUSH_MULTI_SLOT_MAX,
  type RushMultiState,
} from "@/lib/rush-multi";

export type PublicRushMultiResult =
  | { success: true; rushMulti: RushMultiState | null }
  | { success: false; error: string };

const SESSION_EXPIRED = "Ta session a expiré. Reconnecte-toi pour continuer.";
const RATE_LIMITED = "Trop de modifications du rush multi d'affilée. Réessaie dans un instant.";

const saveSchema = z.object({
  characterSlots: z.array(z.string().trim().min(1).max(RUSH_MULTI_SLOT_MAX)).max(RUSH_MULTI_MAX),
  activeSlot: z.string().trim().min(1).max(RUSH_MULTI_SLOT_MAX).optional(),
});

const switchSchema = z.object({
  slot: z.string().trim().min(1).max(RUSH_MULTI_SLOT_MAX),
});

function revalidatePublicRush() {
  try {
    // Route publique ISR : même invalidation que les autres actions du guide.
    revalidatePath("/guides/rush-sylvestre");
  } catch {
    /* best-effort */
  }
}

export async function savePublicRushMulti(raw: unknown): Promise<PublicRushMultiResult> {
  const parsed = saveSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: "Paramètres invalides" };
  const account = await getPublicAccount();
  if (!account) return { success: false, error: SESSION_EXPIRED };
  const limited = await rateLimit(`visitor:rush-multi:${account.userId}`, 30, 60_000);
  if (!limited.success) return { success: false, error: RATE_LIMITED };

  const declared = buildRushMultiDeclared({
    main: { pseudo: account.profile.pseudoDofus, classe: account.profile.classe },
    mules: account.profile.altPseudos,
  });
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
    await db.publicProfile.update({
      where: { userId: account.userId },
      data: { rushMulti: state as never },
    });
  } catch (error) {
    logger.error("[RushMulti public] Enregistrement impossible", { error });
    return { success: false, error: "Impossible d'enregistrer le rush multi." };
  }
  revalidatePublicRush();
  return { success: true, rushMulti: state };
}

export async function switchPublicRushMultiActive(raw: unknown): Promise<PublicRushMultiResult> {
  const parsed = switchSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: "Paramètres invalides" };
  const account = await getPublicAccount();
  if (!account) return { success: false, error: SESSION_EXPIRED };
  const limited = await rateLimit(`visitor:rush-multi:${account.userId}`, 120, 60_000);
  if (!limited.success) return { success: false, error: RATE_LIMITED };

  const declared = buildRushMultiDeclared({
    main: { pseudo: account.profile.pseudoDofus, classe: account.profile.classe },
    mules: account.profile.altPseudos,
  });
  const current = pruneRushMulti(readRushMulti(account.profile.rushMulti), declared);
  if (!current) return { success: false, error: "Aucun rush multi actif" };
  const next = switchRushMultiActive(current, parsed.data.slot);
  if (!next) return { success: false, error: "Personnage hors du rush multi" };

  try {
    await db.publicProfile.update({
      where: { userId: account.userId },
      data: { rushMulti: next as never },
    });
  } catch (error) {
    logger.error("[RushMulti public] Bascule active impossible", { error });
    return { success: false, error: "Impossible de changer de personnage." };
  }
  revalidatePublicRush();
  return { success: true, rushMulti: next };
}

export async function clearPublicRushMulti(): Promise<PublicRushMultiResult> {
  const account = await getPublicAccount();
  if (!account) return { success: false, error: SESSION_EXPIRED };
  const limited = await rateLimit(`visitor:rush-multi:${account.userId}`, 30, 60_000);
  if (!limited.success) return { success: false, error: RATE_LIMITED };
  try {
    await db.publicProfile.update({
      where: { userId: account.userId },
      data: { rushMulti: null as never },
    });
  } catch (error) {
    logger.error("[RushMulti public] Désactivation impossible", { error });
    return { success: false, error: "Impossible de désactiver le rush multi." };
  }
  revalidatePublicRush();
  return { success: true, rushMulti: null };
}
