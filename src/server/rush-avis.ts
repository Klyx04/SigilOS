/**
 * Avis de recherche ≤ niveau 120 — lectures serveur (catalogue + agrégat visiteur).
 *
 * Une seule règle de visibilité par surface :
 *  • membre : `src/server/actions/rush-avis-actions.ts` (guilde, membres ACTIFS) ;
 *  • visiteur connecté : serveur du profil + `showOnDirectory` (même périmètre que les
 *    « succès en commun » du hub visiteurs) ; aucun identifiant de profil dans la réponse ;
 *  • invité : jamais de visibilité des membres (stockage local côté client).
 */

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getPublicAccount } from "@/server/public-account";
import {
  readSuccesCharacters,
  resolveSuccesCharacterSlotOrNull,
  SUCCES_SLOT_MAX,
} from "@/lib/succes-characters";
import {
  RUSH_AVIS_MAX_LEVEL,
  filterRushAvisBounties,
  type RushAvisBounty,
  type RushAvisDoneBy,
  type RushAvisDoneMember,
} from "@/lib/rush-avis";

export type RushAvisOverviewResult =
  | {
      success: true;
      bounties: RushAvisBounty[];
      checkedIds: string[];
      doneBy: RushAvisDoneBy;
    }
  | { success: false; error: string };

const PUBLIC_CATALOG_TAKE = 200;
const PUBLIC_COMPLETIONS_TAKE = 4_000;

export const RUSH_AVIS_BOUNTY_SELECT = {
  id: true,
  name: true,
  level: true,
  zoneName: true,
  slug: true,
  imageUrl: true,
} as const;

/** Catalogue local des avis siphonnés ≤ 120, trié par niveau puis nom. */
export async function loadRushAvisCatalog(): Promise<RushAvisBounty[]> {
  const rows = await db.bounty.findMany({
    where: {
      isBountyMonster: true,
      level: { gt: 0, lte: RUSH_AVIS_MAX_LEVEL },
    },
    select: RUSH_AVIS_BOUNTY_SELECT,
    orderBy: [{ level: "asc" }, { name: "asc" }],
    take: PUBLIC_CATALOG_TAKE,
  });
  return filterRushAvisBounties(rows);
}

const PublicOverviewSchema = z.object({
  characterSlot: z.string().max(SUCCES_SLOT_MAX).optional(),
});

/**
 * Vue du visiteur connecté : ses propres coches (par personnage) + les coches des
 * visiteurs du MÊME serveur qui ont accepté d'apparaître (`showOnDirectory`).
 */
export async function loadPublicRushAvisOverview(
  rawCharacterSlot?: string
): Promise<RushAvisOverviewResult> {
  const parsed = PublicOverviewSchema.safeParse({ characterSlot: rawCharacterSlot });
  if (!parsed.success) return { success: false, error: "Données invalides" };

  const account = await getPublicAccount();
  if (!account) return { success: false, error: "Ta session a expiré. Reconnecte-toi pour continuer." };

  const characters = readSuccesCharacters(account.profile);
  const characterSlot = parsed.data.characterSlot
    ? resolveSuccesCharacterSlotOrNull(parsed.data.characterSlot, characters)
    : "PRINCIPAL";
  if (!characterSlot) return { success: false, error: "Personnage inconnu." };

  try {
    const bounties = await loadRushAvisCatalog();
    const ids = bounties.map((bounty) => bounty.id);

    const [mine, others] = await Promise.all([
      ids.length > 0
        ? db.publicBountyCompletion.findMany({
            where: {
              publicProfileId: account.profile.id,
              characterSlot,
              bountyId: { in: ids },
            },
            select: { bountyId: true },
            take: 200,
          })
        : Promise.resolve([] as Array<{ bountyId: string }>),
      ids.length > 0
        ? db.publicBountyCompletion.findMany({
            where: {
              bountyId: { in: ids },
              profile: {
                dofusServerId: account.profile.dofusServerId,
                showOnDirectory: true,
              },
            },
            select: {
              bountyId: true,
              profile: { select: { id: true, pseudoDofus: true, classe: true } },
            },
            take: PUBLIC_COMPLETIONS_TAKE,
          })
        : Promise.resolve([] as Array<{ bountyId: string; profile: { id: string; pseudoDofus: string | null; classe: string | null } }>),
    ]);

    const checkedIds = mine.map((row) => row.bountyId);
    const byBounty = new Map<string, Map<string, RushAvisDoneMember>>();
    for (const row of others) {
      const members = byBounty.get(row.bountyId) ?? new Map<string, RushAvisDoneMember>();
      members.set(row.profile.id, {
        name: (row.profile.pseudoDofus || "Visiteur").trim().slice(0, 60),
        classe: row.profile.classe ?? null,
      });
      byBounty.set(row.bountyId, members);
    }
    const doneBy: RushAvisDoneBy = {};
    for (const [bountyId, members] of byBounty) {
      doneBy[bountyId] = [...members.values()].sort((a, b) =>
        a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
      );
    }

    return { success: true, bounties, checkedIds, doneBy };
  } catch (error) {
    logger.error("[RushAvis] Agrégat public illisible", { error });
    return { success: false, error: "Avis de recherche indisponible pour l'instant." };
  }
}
