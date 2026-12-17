"use server";

/**
 * Avis de recherche ≤ niveau 120 — actions serveur du Rush.
 *
 * Mêmes tables que le module Succès (`UserBountyCompletion` / `PublicBountyCompletion`) :
 * cocher un avis ici coche le même avis dans l'onglet « Avis de recherche » et dans la
 * fiche boss. Une seule règle de visibilité par surface :
 *  • membre : guilde résolue par `discordGuildId`, profils ACTIFs, par personnage ;
 *  • visiteur connecté : serveur du profil + consentement annuaire (`showOnDirectory`) ;
 *  • invité : catalogue public seulement, aucune visibilité des membres.
 */

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
  readSuccesCharacters,
  resolveSuccesCharacterSlotOrNull,
  SUCCES_SLOT_MAX,
} from "@/lib/succes-characters";
import {
  loadPublicRushAvisOverview,
  loadRushAvisCatalog,
  type RushAvisOverviewResult,
} from "@/server/rush-avis";
import type { RushAvisBounty, RushAvisDoneBy, RushAvisDoneMember } from "@/lib/rush-avis";
import { getUserContext } from "./user-actions";

const InternalOverviewSchema = z.object({
  guildId: z.string().trim().min(1).max(32),
  characterSlot: z.string().max(SUCCES_SLOT_MAX).optional(),
});

const GUILD_MEMBERS_TAKE = 1_000;
const GUILD_COMPLETIONS_TAKE = 20_000;

/** Catalogue seul (lecture publique des avis siphonnés ≤ 120). */
export async function getRushAvisCatalog(): Promise<
  { success: true; bounties: RushAvisBounty[] } | { success: false; error: string }
> {
  try {
    return { success: true, bounties: await loadRushAvisCatalog() };
  } catch (error) {
    logger.error("[getRushAvisCatalog] Erreur", { error });
    return { success: false, error: "Impossible de charger les avis de recherche." };
  }
}

/** Vue visiteur connecté (couture serveur pour l'overlay public). */
export async function getPublicRushAvisOverview(
  characterSlot?: string
): Promise<RushAvisOverviewResult> {
  return loadPublicRushAvisOverview(characterSlot);
}

/**
 * Vue membre : catalogue ≤ 120, coches du personnage sélectionné et liste des membres
 * ACTIFS de la guilde ayant déjà coché chaque avis (une entrée par profil).
 */
export async function getRushAvisOverview(
  rawGuildId: string,
  rawCharacterSlot?: string
): Promise<RushAvisOverviewResult> {
  const parsed = InternalOverviewSchema.safeParse({
    guildId: rawGuildId,
    characterSlot: rawCharacterSlot,
  });
  if (!parsed.success) return { success: false, error: "Données invalides" };

  const ctx = await getUserContext(parsed.data.guildId);
  if (!ctx.isAuthenticated || !ctx.profileId) return { success: false, error: "Non autorisé" };
  if (!ctx.canViewSucces) return { success: false, error: "Accès refusé" };

  try {
    const profile = await db.userProfile.findUnique({
      where: { id: ctx.profileId },
      select: { pseudoDofus: true, classe: true, altPseudos: true },
    });
    const characters = readSuccesCharacters(profile ?? {});
    const characterSlot = resolveSuccesCharacterSlotOrNull(parsed.data.characterSlot, characters);
    if (!characterSlot) return { success: false, error: "Personnage inconnu." };

    const bounties = await loadRushAvisCatalog();
    const ids = bounties.map((bounty) => bounty.id);

    const [myRows, guildConfig] = await Promise.all([
      ids.length > 0
        ? db.userBountyCompletion.findMany({
            where: {
              userId: ctx.profileId,
              characterSlot,
              bountyId: { in: ids },
            },
            select: { bountyId: true },
            take: 200,
          })
        : Promise.resolve([] as Array<{ bountyId: string }>),
      db.guildConfig.findUnique({
        where: { discordGuildId: parsed.data.guildId },
        select: { id: true },
      }),
    ]);

    const checkedIds = myRows.map((row) => row.bountyId);
    const doneBy: RushAvisDoneBy = {};

    if (guildConfig && ids.length > 0) {
      const [members, completions] = await Promise.all([
        db.userProfile.findMany({
          where: { guildId: guildConfig.id, status: "ACTIVE" },
          select: {
            id: true,
            pseudoDofus: true,
            discordNickname: true,
            classe: true,
            user: { select: { image: true } },
          },
          take: GUILD_MEMBERS_TAKE,
        }),
        db.userBountyCompletion.findMany({
          where: {
            bountyId: { in: ids },
            user: { guildId: guildConfig.id, status: "ACTIVE" },
          },
          select: { bountyId: true, userId: true },
          take: GUILD_COMPLETIONS_TAKE,
        }),
      ]);

      const memberById = new Map(members.map((member) => [member.id, member]));
      const byBounty = new Map<string, Set<string>>();
      for (const row of completions) {
        if (!memberById.has(row.userId)) continue;
        const set = byBounty.get(row.bountyId) ?? new Set<string>();
        set.add(row.userId);
        byBounty.set(row.bountyId, set);
      }
      for (const bounty of bounties) {
        const done = byBounty.get(bounty.id);
        if (!done || done.size === 0) continue;
        const list: RushAvisDoneMember[] = [...done]
          .map((profileId) => {
            const member = memberById.get(profileId)!;
            return {
              name: (member.pseudoDofus || member.discordNickname || "Membre").trim().slice(0, 60),
              imageUrl: member.user?.image ?? null,
              classe: member.classe ?? null,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
        doneBy[bounty.id] = list;
      }
    }

    return { success: true, bounties, checkedIds, doneBy };
  } catch (error) {
    logger.error("[getRushAvisOverview] Erreur", { error });
    return { success: false, error: "Impossible de charger les avis de recherche." };
  }
}
